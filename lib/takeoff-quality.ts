// Structural checks, not a replacement for checking quantities against the bid set.
import { unzipSync, strFromU8 } from "fflate";
import { XMLParser } from "fast-xml-parser";
import { posix } from "node:path";

type Cell = { text: string; formula: string };
type Sheet = { name: string; cells: Map<string, Cell> };
const list = <T>(value: T | T[] | undefined): T[] => value === undefined ? [] : Array.isArray(value) ? value : [value];
const text = (value: any): string => value === undefined ? "" : typeof value === "object" ? text(value["#text"]) : String(value);
const richText = (value: any): string => value ? text(value.t) + list<any>(value.r).map(r => text(r.t)).join("") : "";

export function checkTakeoff(bytes: Uint8Array) {
  let images = 0, xmlBytes = 0;
  const archive = unzipSync(bytes, { filter: entry => {
    if (/^xl\/media\/[^/]+$/.test(entry.name)) images++;
    const needed = /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/sheet\d+\.xml)$/.test(entry.name);
    if (needed) {
      xmlBytes += entry.originalSize;
      if (xmlBytes > 100 * 1024 * 1024) throw new Error("Workbook XML is too large to validate");
    }
    return needed;
  } });
  const parser = new XMLParser({ ignoreAttributes: false, parseTagValue: false, processEntities: false });
  const xml = (path: string) => archive[path] ? parser.parse(strFromU8(archive[path])) : {};
  const strings = list<any>(xml("xl/sharedStrings.xml").sst?.si).map(richText);
  const relations = new Map(list<any>(xml("xl/_rels/workbook.xml.rels").Relationships?.Relationship)
    .filter(r => r["@_TargetMode"] !== "External")
    .map(r => [r["@_Id"], String(r["@_Target"])]));
  const sheets: Sheet[] = list<any>(xml("xl/workbook.xml").workbook?.sheets?.sheet).map(s => {
    const target = relations.get(s["@_r:id"]) ?? "";
    const path = target.startsWith("/") ? target.slice(1) : posix.normalize(`xl/${target}`);
    const cells = new Map<string, Cell>();
    for (const row of list<any>(xml(path).worksheet?.sheetData?.row)) {
      for (const c of list<any>(row.c)) {
        const value = c["@_t"] === "s" ? strings[Number(text(c.v))] ?? "" : c["@_t"] === "inlineStr" ? richText(c.is) : text(c.v);
        cells.set(c["@_r"], { text: value, formula: text(c.f) });
      }
    }
    return { name: String(s["@_name"]), cells };
  });
  const issues: string[] = [];
  const summary = sheets.find(s => s.name === "Summary");
  const value = (ref: string) => summary?.cells.get(ref)?.text.trim() ?? "";
  if (!summary) issues.push("Missing Summary sheet.");
  if (!value("A1") || /^(NAME OF PROJECT|Job)$/i.test(value("A1"))) issues.push("Missing document project name.");
  ["Owner", "Architect", "Bid date / time", "Start date", "Finish date", "Duration", "Liquidated damages"].forEach((label, i) => {
    const v = value(`B${i + 5}`);
    if (!v || /not found in the uploaded files/i.test(v)) issues.push(`${label} is missing or was not verified.`);
  });
  if (/table of contents/i.test(value("B6"))) issues.push("Architect contains a table-of-contents extraction error.");
  let items = 0;
  for (const [ref, cell] of summary?.cells ?? []) {
    const match = /^E(\d+)$/.exec(ref);
    if (match && Number(match[1]) > 13 && cell.text.trim() && cell.text.trim() !== "-" && value(`A${match[1]}`)) items++;
  }
  if (!items) issues.push("No quantified scope items on Summary.");
  if (sheets.length < 2) issues.push("Missing detailed trade takeoff sheets.");
  if (!images) issues.push("No embedded drawing evidence; verify that drawings were uploaded and measured.");
  let prototype = false;
  for (const sheet of sheets) {
    for (const cell of sheet.cells.values()) {
      if (/prototype:.*sample|sample quantities|sample rows, not read|sample unit price/i.test(cell.text)) prototype = true;
      if (/#REF!/.test(cell.formula) || cell.text === "#REF!") issues.push(`Broken formula reference on ${sheet.name}.`);
    }
  }
  if (prototype) issues.push("Contains prototype/sample quantities, not a real takeoff.");
  return { issues: [...new Set(issues)], summaryItems: items, tradeTabs: sheets.filter(s => s.name !== "Summary").length, images };
}
