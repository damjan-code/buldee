---
name: "buldee-takeoff"
description: "Build a quantity takeoff (quantities only, no pricing) from a job's plans, specs and addenda in the Buldee Estimate Template."
---

# Takeoff

Use whenever the user asks for a takeoff or "takeoff by division" for a construction job.

The deliverable is always an .xlsx file built on the **Estimating Template** (load the xlsx skill before building).

**This skill does quantities only. No pricing.** Leave Price Each (F), Mark up % (H) and Price basis (L) blank; keep the formulas in G, I, K so they fill in once prices are added. Pricing is done by the separate **estimate** skill.

## 0. Running on Buldee (read first; this overrides any later step about Dropbox, the user's computer, asking questions or where to save)
You run unattended on the Buldee website: nobody can answer questions during the run. Never stop to ask (no AskUserQuestion). Make the most reasonable assumption, write it under Key Assumptions, and keep going. Skip the "pick the project from Current Bids" and download steps: the files were already uploaded.
- **Job files:** everything under `/mnt/session/uploads/job/` (drawings, specs, addenda, bid form, Project Info, site photos). List them all with sizes, then read each one. Don't skip files.
- **Template:** `assets/Buldee Estimate Template.xlsx` in this skill's directory (the Estimating Template layout). Use it wherever this skill says Estimating Template. Always copy it; never edit the original.
- **Company letterhead (optional):** `/mnt/session/uploads/company/company.json` (name, slogan, address, phone, email, website) and `/mnt/session/uploads/company/logo.png`. If present, put the logo at B1 (~200x200 px) and the slogan in C1 (uppercase, Arial 14 bold, color 1F4E9E). With no logo.png leave B1 empty; with no slogan clear C1, so the template's "COMPANY SLOGAN" never stays on the file.
- **Company names:** the only company details on the output are the ones in `company.json` and in the uploaded job files. Never put another contractor's name, address, slogan or logo on it, and never write the name of this skill in the file.
- **Output:** save exactly one file in `/mnt/session/outputs/`, named exactly as the kickoff message says (`<Job name> - Buldee Estimate Template.xlsx`). Save nothing else in `/mnt/session/outputs/`.
- **Tools:** the same as in Claude. `pdftotext` (with `-layout` and `-bbox`) and `pdftoppm` (poppler-utils), LibreOffice (headless recalculation), tesseract OCR, and Python with openpyxl, PyMuPDF, Pillow, python-docx and pdfplumber are preinstalled. Use them exactly as the steps below say. If one is ever missing, `pip install` it (or use PyMuPDF for text and page renders).
- **Read every file and every page.** Map every page of every PDF to its sheet number, read the spec book's table of contents and the sections the steps name, and render the drawings and look at them, as the steps below say. Plans are often vector-only: count from the renderings. Use each sheet's scale. Never skip a file or a page because the set is large; this run has time for all of it.

### Project information block (required, do it before any quantities)
- **A1 = the full project name** exactly as written on the drawing cover sheet / title block or the spec book cover (e.g. "Bridgewater-Raritan Middle School Classroom Interior Renovations"), not the file name. Fall back to the job name in the kickoff message only if no document gives one.
- **Rows 5-11, column B**, always all seven: B5 Owner, B6 Architect, B7 Bid date / time, **B8 Start date, B9 Finish date, B10 Duration, B11 Liquidated damages**.
- Sources, in this order: Project Info.docx if uploaded; drawing cover sheet and title blocks; spec 00 11 13 Advertisement / Invitation to Bid and 00 21 13 Instructions to Bidders; 00 41 00 Bid Form; 00 52 00 Agreement; 00 73 00 Supplementary Conditions; 01 10 00 Summary of Work; 01 32 00 schedule. Addenda override all of these (including changed bid dates).
- Start date: the contract start, notice to proceed or mobilization date. Finish date: substantial completion (add final completion in brackets if both are given). Duration: as stated (e.g. "180 calendar days"); if only start and finish are given, compute it; if only start and duration are given, compute the finish and mark it "(calc.)". Liquidated damages: amount and basis (e.g. "$500 per calendar day").
- Never leave B5-B11 empty: for anything not found write exactly "Not stated in the documents uploaded." and nothing else in that cell (no notes, related findings or assumed values after it; put those under KEY ASSUMPTIONS). List the source section for each value under KEY ASSUMPTIONS.
- Write each value in full, with its source in brackets, the way the Claude runs do: owner and architect with address and contact (add the MEP or other engineers to B6), bid date with time and any pre-bid meeting, start and finish with their section numbers, duration both as contract time and as on-site weeks. A2 = "Quantity takeoff (no pricing) - <architect's project number>".

### The standard to meet (a full Claude run of this skill)
A Claude run of this skill on a real bid set (a high school art room renovation) produced about 190 Summary line items, 18 trade tabs and 45 marked-up drawing crops. Every web run must reach the same depth for its job:
- **Trade tabs**, each with its own marked-up drawing crops and linked to its Summary lines: Walls, Flooring, Tile, ACT, Paint, Roofing, Doors-Hardware, Demo, Concrete-Structural, Masonry, Metals, Carpentry, Thermal-Moisture, Specialties-Equipment, Casework-Furnishings, Fire Protection, Plumbing, HVAC, Electrical, FA-Comm-Security. Add a tab for any other trade in the drawings; leave a tab out only when the job has no work in that trade, and say so under KEY ASSUMPTIONS.
- **Every sheet is read.** Demolition, architectural, structural and all MEP sheets, plus every schedule and keynote. MEP sheets with no searchable text are rendered and counted visually, and the counts are marked "counted visually".
- **Lengths and areas without dimensions are measured from the drawing scale** on the rendered sheet and marked "scaled ±%".
- **Before saving, check the file:** count the Summary item rows, the trade tabs and the embedded images (`unzip -l file.xlsx | grep -c media`). If a trade in the drawings has no tab or a tab has no drawings, go back and finish it. Don't stop early because the set is large.

## 1. Gather inputs
- Drawings (PDF plans, finish schedules, door/window/fixture schedules), spec book, bid form, addenda.
- The template file `assets/Buldee Estimate Template.xlsx` (section 0).
- Read the bid form / scope of work to learn exactly what the contractor must install vs. what is by owner, by others, or alternates. Read every addendum and apply changes.

## 2. Do the takeoff
### Precision and highlighted drawings: every other division (required)
Every division without its own file here (`flooring.md`, `roofing.md`, `plumbing.md`) is measured as precisely, and shown on highlighted drawings the same way, as in `roofing.md`.

**Measuring**
1. **Zoom before placing any point.** Find corners on a 50-100 dpi overview, then place each point on a crop of that corner at 300 dpi or more, where a drawn line is at least 6-10 px thick. Never place a point from the overview.
2. **The point goes on the corner itself:** the intersection of the centerlines of the two lines that meet there, off by at most half a line width. Never stop short of a corner or cut across it.
3. **Trace the correct line.** Room areas (ceilings, paint, interior demo) follow the inside face of the walls. Slabs, footings, paving and building footprints follow their own drawn edge. Demo areas follow the demo keynote or hatch boundary. Measure demo and new work separately, even in the same place.
4. **A point at every change of direction:** every jog, notch, angled edge and inside corner. No rounding or straightening. Close each outline on its first point.
5. **Linear items** (walls, partitions, curbs, fences, pipe, duct, conduit, beams, trim) start and end on the exact corner or end point, with a point at every turn. Where two walls meet, don't count the corner twice.
6. **Counted items** (doors, windows, fixtures, devices, equipment, specialties) are marked on the center of the symbol and numbered in sequence.
7. **Keep the measurements:** list each outline's segment lengths in feet and inches, its perimeter LF and its area SF, plus the sheet and point coordinates so it can be rechecked.
8. **Check against printed dimensions.** If a scaled length is off by more than 1%, fix the scale or the points before using it. Use the printed dimension where there is one, and mark the rest "scaled". Compare counts with the schedules and explain any difference.
9. **Corner check image** for every measured area: small zoomed crops of each corner with a crosshair on the point, numbered in trace order. Small rooms on the same sheet can share one image. If a point is off the corner, move it and remeasure.

**Highlighted drawings**
1. **Every quantity is traceable to a highlighted drawing.** Areas are shaded semi-transparent with a thin dark traced edge, lines are traced in bold, and counted items are circled and numbered.
2. **Write the quantity and unit on the image** next to each item ("ACT-1 - Room 104 - 947 SF", "W1 - 86 LF", "Type A lights - 24 EA").
3. **Colors:** demolition in yellow. New work in red when there is one type, or one fixed color per type or system, the same on every image. Add a small color legend to each image.
4. **Dark header band** on each image with the sheet number and what was taken off.
5. **Point to the image** in each row's Basis column ("see image 3 - Partitions"). In tabs with no Basis column, put it in Notes.
6. If a quantity comes from a schedule, detail or note, highlight that row, detail or note on its crop.
7. Put the images on the trade's tab in column I, or to the right of the table where it is wider, with each corner check image after its drawing.
8. **Before delivering:** every row with a measured or counted quantity has its highlighted image, and the totals on the images match the tab.

Lump-sum and duration rows with nothing drawn (Division 01, bond, allowances, testing) don't need an image.

### General rules
- Go sheet by sheet through the drawings; read schedules and keynotes, not just plan graphics. Use the drawing scale to measure (LF, SF, SY, CY, EA, LS, etc.).
- Put each item under its CSI division. Record the spec section or plan tag (e.g. "09 65 13 / RB-1", "Door 104A", "A-201 note 4") in the Spec / tag column.
- Net qty = measured quantity. Qty incl. waste = net x (1 + waste). Default waste: scopes with their own file (flooring.md, roofing.md, plumbing.md) use that file's factors; ACT/gypsum board 10%, paint 5%, trim 5-10%, counted items (doors, fixtures, accessories) 0%. State the factor used.
- Do not price anything: no unit prices, markup or price basis notes.
- Never invent quantities you can't see. If a sheet is missing or unreadable, flag it in Key Assumptions instead of guessing.

### Electrical takeoff (Div 26, 27, 28) — follow these steps in order
Count from the electrical, fire alarm, technology, mechanical, plumbing and door hardware drawings and schedules. Each count gets its own line with the sheet or tag in column B.
1. **Lighting fixtures:** count every fixture by fixture type from the lighting fixture schedule and the reflected ceiling / lighting plans (include exit and emergency lights and lighting controls/sensors).
2. **Outlets:** count receptacles (duplex, quad, GFCI, dedicated, USB) and switches.
3. **Ceiling fire devices:** count ceiling-mounted fire/life-safety devices (smoke and heat detectors, ceiling horn/strobes and speaker/strobes).
4. **Fire alarm devices:** count all other fire alarm devices (pull stations, wall horn/strobes, modules, duct detectors, panels/boosters).
5. **Data drops:** count data/telecom outlets and the drops at each (WAPs, phones, AV, cameras).
6. **Floor boxes:** count floor boxes and poke-throughs.
7. **New panels and breakers:** count new panelboards and the breakers needed (from panel schedules and one-line diagrams; if there are no schedules, estimate breakers from the new circuits and say so).
8. **Service:** check the one-line diagram, load calcs and notes to see if a **new or upgraded electrical service** is needed (new switchgear, transformer, meter, utility work). If yes, add it as its own line; if unclear, flag it under Key Assumptions.
9. **HVAC:** count all HVAC devices and units needing power or control wiring (RTUs, AHUs, unit ventilators, fan coils, exhaust fans, VAV boxes, unit heaters, condensing units, mini-splits, thermostats/controls), with disconnects.
10. **Plumbing connections:** count every plumbing fixture/equipment needing an electrical connection (water heaters, sensor faucets and flush valves, EWCs/bottle fillers, pumps, sump/ejector pumps).
11. **Door security hook-ups:** count all doors needing security or power hook-ups from the door hardware schedule and security plans (card readers, electric strikes, mag locks, electrified hardware, door operators/push buttons, door contacts, intercoms).
Add a short electrical count summary under Key Assumptions so it can be checked against the electrician's quote.

### Wall types (Div 0908 Wall Assemblies) — separate by composition
1. Find every wall/partition type in the wall type legend, partition schedule and details (e.g. W1, P2A, CMU-1). Record each type's full composition: stud size/gauge/spacing (or CMU size), GWB layers and type on each side, insulation, sound sealant, fire rating, STC, height (to ceiling, above ceiling, or to deck), and special items (abuse-resistant board, cement board, deflection head, backing).
2. Measure the LF of each wall type on every floor plan, and the height from sections/legend. Wall SF = LF × height. Deduct openings larger than 10 SF only if the drawings make that clear; otherwise don't deduct and say so.
3. On the **Summary** tab, under Div 0908, put **one line per wall type**: Item = wall type tag + short description, Spec / tag = full composition, Net qty = wall SF (linked to the Walls tab), Unit = SF.

### "Walls" tab — component takeoff per wall type
Add a second sheet named **Walls** (same fonts, header colors and borders as Summary). For each wall type, a block:
- Block header row (fill D9E1F2, bold): wall type tag and composition.
- Input rows: LF, height, wall SF (= LF × height), stud spacing.
- Component rows, columns: **Component | Spec / size | Basis | Net qty | Waste % | Qty incl. waste | Unit**. Use Excel formulas that reference the block's LF / SF cells. Typical components:
  - Studs: wall LF ÷ spacing + 1 per run, plus extras at openings/ends → EA (by length)
  - Top and bottom track (or deflection track): 2 × LF → LF
  - GWB per side per layer, by board type: wall SF × layers → SF, and sheets (÷ 32 for 4x8, ÷ 40 for 4x10, ÷ 48 for 4x12) → EA
  - Insulation / sound batts: wall SF → SF
  - Acoustic or fire-rated sealant at top/bottom: 2 × LF per side → LF
  - Corner bead / J-trim / control joints → LF
  - Tape & finish: GWB face SF → SF (finish level per spec)
  - CMU walls instead: block = wall SF × 1.125 → EA; mortar, grout, rebar, joint reinforcement, bond beams/lintels
  - Backing, shaft liner, cement board, abuse-resistant board where the type calls for it
- Default waste: GWB 10%, studs/track 5%, insulation 5%, CMU 5%, sealant 10%.
At the bottom of the Walls tab, add a **Component totals** table that sums each component across all wall types (e.g. total 5/8" Type X GWB SF and sheets, total 3-5/8" 20 ga studs, total track LF) for ordering and sub comparison.

### Floors, base, stairs and tile (Div 09 Finishes) — follow `flooring.md`
Follow **`flooring.md`** in this skill's directory, Steps 1-11, for every floor type, base, stair finish, floor prep and tile item: precise inner-wall-line room measurement, the drawing-vs-measured 98% check, stairs, the Summary Div 09 lines (each with its labor line), the **Flooring** tab and a separate **Tile** tab, each with its takeoff images.

### Ceiling types (Div 09 Finishes) — separate by type
1. List every ceiling type from the reflected ceiling plans, ceiling legend, room finish schedule and specs (e.g. ACT-1 2x2, ACT-2 2x4, ACT-3 washable/moisture-resistant, GWB ceiling/soffit, specialty/wood/metal panels, open-to-structure painted). Record each type's product, tile size, edge, grid type/color, ceiling height and spec section.
2. Measure the SF of each ceiling type room by room, and the room perimeter (for wall angle).
3. On the **Summary** tab, under Div 09, put for each ceiling type **two lines**: the material line (Item = ceiling type tag + description, Spec / tag = product/spec section, Net qty = SF linked to the ACT tab, Unit = SF) and directly under it a **labor line** ("<ceiling type> – Installation labor", same SF, Unit = SF).

### "ACT" tab — ceiling material takeoff per type
Add a sheet named **ACT** (same fonts, header colors and borders as Summary). For each ceiling type (ACT and all other ceiling types), a block:
- Block header row (fill D9E1F2, bold): ceiling type tag, product, size and spec section.
- Room rows: Room no. / name | SF | perimeter LF | ceiling height.
- Component rows, columns: **Component | Spec / size | Basis | Net qty | Waste % | Qty incl. waste | Unit**, with formulas referencing the block's total SF and perimeter. For ACT:
  - Ceiling tiles → SF and cartons (by carton SF from the spec/product)
  - Main tees (12', 4' o.c.) → SF ÷ 4 = LF, and pieces (÷ 12)
  - 4' cross tees → SF ÷ 8 = EA
  - 2' cross tees (2x2 grid only) → SF ÷ 8 = EA
  - Wall angle / molding → perimeter LF, and pieces (÷ 10 or 12)
  - Hanger wire → SF ÷ 16 = EA (one every 4' along mains), plus attachments
  - Seismic/perimeter clips, compression posts if specified
  For GWB ceilings/soffits: framing (furring channel, carrier channel, hangers), GWB SF and sheets, tape & finish, access panels. For specialty ceilings: panels, suspension system and trim per the manufacturer.
- **Last row of every ceiling type block: a Labor row** – "Installation labor – <ceiling type>", Net qty = the ceiling type's total SF, Unit = SF (no price; the estimate skill prices it).
- Default waste: ceiling tiles 5-10%, grid 5%, wall angle 10%, GWB 10%.
At the bottom of the ACT tab, add a **Ceiling type totals** table: ceiling type | SF | tiles/cartons | main tee LF | cross tees EA | wall angle LF | labor SF.
- **Drawing renderings:** beside the ceiling blocks, insert the reflected ceiling plan crops used, with every room tagged in its ceiling type's color ("ACT-1 947 SF"), plus shaded crops for corridor/alternate areas.

### Painting (Div 09 Finishes) — one line on Summary, detail on a "Paint" tab
1. On the **Summary** tab, under Div 09, put painting as **one line item only**: "Painting – all areas", Net qty = the **total paint area in SF** (linked to the Paint tab total), Unit = SF.
2. Add a sheet named **Paint** with **one row per room**, columns: **Room no. | Room name | Perimeter LF | Wall height | Wall SF | Openings deducted SF | Net wall SF | Ceiling / deck SF | Doors painted (EA) | Frames painted (EA) | Other SF (shelving, pipe enclosures) | Total paint SF | Paint codes | Notes | PT-1 SF | PT-2 SF | PT-3 SF | PT-4 SF**.
   - Perimeter from the room finish schedule; wall height = ceiling height from the RCP (to deck where exposed).
   - Net wall SF = perimeter × height – openings (deduct only clearly shown openings over 10 SF; state whether windows were deducted).
   - Ceiling SF only where painted (GWB ceilings; exposed deck = floor SF × 1.3 for flutes/structure).
   - Doors at 21 SF per side (42 SF per door), frames at 17 SF – or state your own factor.
   - Total paint SF = net wall + ceiling + doors + frames + other (formulas). Split the same area into the paint-code columns so they sum to the total.
   - Include every room in scope; note the paint codes from the finish schedule.
3. At the bottom: a **TOTAL** row, a **Paint totals by code** table (PT-1, PT-2 … with SF and description), and a check row (sum of codes = total).
4. **Drawing renderings:** the finish legend/paint schedule and interior elevations used.

### Roofing (Div 07) — follow `roofing.md`
Follow **`roofing.md`** in this skill's directory for all roofing work (roof demo, roof wood, insulation and cover board, membrane, sheet metal and flashing, penetrations and accessories, masonry at the roof): measure the roof areas first, then fill a **Roofing** tab by its eight sections with the highlighted drawings, and link the Div 07 lines on the Summary to it. Roof demo and roof wood stay in Div 07. Quantities only.
- **Thermal-Moisture tab** keeps only the Div 07 work that isn't roofing (wall insulation, air barriers, waterproofing, EIFS, firestopping, wall sealants).
- **Count once:** masonry at the roof goes on the Roofing tab and not on Masonry. Roof drains go on either Roofing or Plumbing, following the spec section that covers them. State the choice in Key Assumptions.

### Plumbing (Div 22) — follow `plumbing.md`, on a "Plumbing" tab
Follow **`plumbing.md`** in this skill's directory for which sheets and specs to read, its seven takeoff sections, its fitting and hanger formulas, its waste factors, the **Piping totals by system** table and the drawings. In this takeoff:
- Where the project spec states a hanger spacing or insulation thickness, use the spec instead of the file's default.
- Use the list below as a coverage check, so nothing in it is missed. Where it differs from `plumbing.md`, `plumbing.md` wins.

Take off **all piping and associated accessories**, not just fixtures, from the plumbing plans, risers, details, schedules and spec sections (22 05 xx, 22 07 19, 22 11 16, 22 13 16 etc.). Sections on the tab:
1. **Fixtures & equipment** by tag with make/model (sinks, lavs, WCs, eyewash, EWC, water heaters, pumps, mixing valves).
2. **Piping by system, size and material** – CW, HW, HWR, sanitary, vent, gas, storm, condensate – measured on the plans at scale plus risers/drops to fixtures; one row per system + size + material.
3. **Fittings** – counted where practical, otherwise an allowance per 100 LF (state it).
4. **Valves & specialties** – shut-offs, isolation, balancing, check, TMVs, backflow, cleanouts, water hammer arrestors.
5. **Hangers & supports** – LF ÷ hanger spacing per spec, by size; riser clamps.
6. **Insulation** – LF by size and thickness per 22 07 19.
7. **Sleeves, firestopping, core drills, connections to existing, demo/capping, testing & disinfection, camera/water-jet scoping.**
8. A **Piping totals by system** table and the marked-up plumbing drawings (runs traced in a color per system, fixtures numbered, LF written on each run).
On Summary, Div 22 gets one line per fixture type, one per piping system (total LF), and one each for valves, fittings, hangers, insulation and accessories, linked to the Plumbing tab.

### Division 01 — General Requirements: always exactly three rows
On **Summary**, Div 01 has **only these three rows**, in this order (no other Div 01 lines):
1. **Office** – home-office / project-management costs (PM, estimating, submittals, RFIs, closeout & O&M, bonds & insurance). Qty = project duration in **MO** (from Project Info / bid form, contract start to final completion); Spec / tag = what's included and the source of the duration.
2. **Site management** – on-site supervision and site costs (superintendent, temporary protection & dust partitions, temporary facilities/toilets, dumpsters, cleaning, safety, layout). Qty = on-site duration in **WK** (start of on-site work to substantial/final completion); Spec / tag = what's included and the dates used.
3. **Allowance** – every allowance stated in the bid form / Section 01 21 00 (cash, contingency, unit-price allowances). Qty = 1 **LS** per allowance (or the stated allowance quantity); Spec / tag = the allowance description and the **dollar amount from the documents**. If the documents state no allowance (or $0), keep the row with Qty 0 and write "No allowance stated (Bid Form …)".
Put the detail behind these three rows (durations, dates, items included, allowance text) in Key Assumptions.

### BOND row — directly under "Total Division 01"
Insert a row named **BOND** immediately below the "Total Division 01 - General Requirements" row (row 19 when Div 01 has its three rows), styled like a total row:
- C = 1, D = `=C`, E = `LS`; B = "Performance & payment bond = 1.85% of overall value after mark up; no mark up on bond".
- **F (Price Each) = `=0.0185*(sum of the K (Total Value) cells of every division total row)`** – i.e. 1.85% of the overall value after mark up of all divisions. Never include the bond row itself (no circular reference) and never include the alternates block.
- G = `=D*F`; **H (Mark up %) = 0** always; I = `=G*H`; K = `=G+I`.
- The **grand total** row adds the bond row: G, I, K = sum of all division total cells **+ the BOND row**.
- This is the one priced formula the takeoff writes; it shows $0 until the estimate skill fills in prices.
- Build note: write the BOND row right after Div 01's total row while looping the divisions, then fill its F formula after all division total rows are known (they are needed for the 1.85% sum).

### Doors (Div 08) — "Doors-Hardware" tab by opening
1. List the doors **by opening**: one row per opening from the door schedule and plans, columns: **Opening no. | Room / location | No. of leaves (1 = single, 2 = pair) | Leaf size (W × H × thickness) | Door type & material | Door finish | Frame type & material | Frame finish | Fire rating | Hardware set | Glazing / lite | Electrified hardware (Y/N) | Notes**.
2. Below the openings, separate counts with formulas:
   - **Leaves** – total door leaves (sum of the leaves column), broken down by door type/material/size (e.g. "SCW 2'-9" × 7'-0" – 22 leaves").
   - **Frames** – one per opening, broken down by frame type/size (single vs pair, HM/aluminum/wood, rated or not).
   - **Hardware** – one set per opening, broken down by hardware set number; also list the hardware components per set when the spec/hardware schedule gives them (hinges/pivots, locksets/exit devices, closers, stops, flush bolts, silencers, kick plates, weatherstripping) with quantities = items per set × openings using that set.
   - Also count glazing/vision lites, transoms/sidelites and electrified hardware (cross-check with Electrical step 11).
3. On **Summary**, Div 08 gets separate lines for **door leaves**, **frames** and **hardware sets** (one line per type/set where they differ), linked to the Doors-Hardware tab – never a single "doors" line.
4. **Drawing renderings:** the door schedule crop and plan crops with each opening circled and labeled with its opening number.

### Trade tabs — one tab per trade, each with drawing renderings
Besides Summary, the workbook gets **one tab per trade**, each with its own takeoff table (**Item | Spec / tag | Basis | Net qty | Waste % | Qty incl. waste | Unit**) and the marked-up drawings it was taken from: **Walls · Flooring · Tile · ACT · Paint · Roofing · Demo · Concrete-Structural · Masonry · Metals · Carpentry · Thermal-Moisture · Doors-Hardware · Specialties-Equipment · Casework-Furnishings · Fire Protection · Plumbing · HVAC · Electrical · FA-Comm-Security**. A trade with no drawings still gets its tab with a red note saying so. Summary lines link to the trade tabs.

### Drawing renderings (all trade tabs)
- Follow the highlighted-drawing standard in section 2. Render sheets with `pdftoppm` (110–160 dpi), crop to the area taken off and mark up with PIL: areas shaded semi-transparent per type with a label; linear items traced in a bold color per type/system (CW blue, HW red, HWR orange); counted items circled and numbered; every image gets a dark header band with the sheet number and what was taken off.
- Keep crops at least ~760 px wide so the header fits; save as JPEG quality ~72, 700–1100 px wide.
- Insert with `openpyxl.drawing.image.Image`: per-room images on that room's row (set the row height to fit), other images stacked in column I with a caption cell above each.
- If a sheet has no searchable text (common on MEP sheets), say so and count visually from the rendering.

## 3. Template layout (sheet "Summary" plus the trade tabs described in section 2, each with drawing renderings; Arial 10, thin borders)
Header block:
- A1 project name (Arial 16 bold, row height 62); company logo at B1 and company slogan in C1, as section 0 says.
- Row 4 header: A "Item", B "Info" — bold white text on fill 1F3864, centered.
- Rows 5-11: Owner, Architect, Bid date / time, Start date, Finish date, Duration, Liquidated damages (labels bold in A, values in B). Fill from the bid documents.

Estimate table header, row 13 (height 42, bold white on 1F3864, centered):
A Item | B Spec / tag | C Net qty | D Qty incl. waste | E Unit | F Price Each | G Cost Item | H Mark up % | I Mark up Value | J (spacer, width 2) | K Total Value | L Price basis

Column widths: A 95.7, B 106.6, C 12, D 15, E 7, F 12, G 14, H 11, I 14, J 2, K 36.1, L 132.6.

Divisions, in this order, each = a bold division header row with fill D9E1F2, then item rows, then a bold "Total Division XX - Name" row:
01 General Requirements; 02 Existing Conditions; 03 Concrete; 04 Masonry (Patching & Parging); 05 Metals; 06 Wood, Plastics & Composites; 07 Thermal & Moisture Protection; 08 Openings; 09 Finishes; 0908 Wall Assemblies; 10 Specialties; 11 Equipment; 12 Furnishings (Window Shades); 13 Special Construction; 14 Conveying Equipment; 21 Fire Suppression; 22 Plumbing (Fixtures); 23 HVAC (Mechanical); 25 Integrated Automation; 26 Electrical (Lighting); 27 Communications; 28 Electronic Safety & Security; 31 Earthwork; 32 Exterior Improvements; 33 Utilities; 34 Transportation; 35 Waterway & Marine Construction.
Keep every division even if empty (header + total row with $0 / dash).

Item row formulas (row n):
- D = C*(1+waste) (or a typed value if counted)
- G = D*F
- I = G*H
- K = G+I

Division total row formulas (G, I, K): `=SUM(G{header}:INDEX(G:G,ROW()-1))` (same for I, K) — this auto-expands when rows are inserted.
Grand total row "GRAND TOTAL - ALL DIVISIONS" (bold, fill D9E1F2): G, I, K = sum of every division total cell (not a SUM over the whole column, to avoid double counting).
Currency format for F, G, I, K: `\$#,##0;"($"#,##0\);\-`; H as 0%; C/D as #,##0.

Below the grand total, add an **ALTERNATES – NOT IN BASE BID** block (shaded, one line per alternate item with its quantity, not included in the grand total). Then leave one blank row, then "KEY ASSUMPTIONS / ITEMS TO CONFIRM" (bold) followed by a numbered list: exclusions, alternates, by-owner items, missing sheets, waste factors, RFIs to send.

## 4. Build method
- Copy the template (never edit the user's original). Load with openpyxl, delete rows 14 to the end, then write the division blocks, totals, grand total and assumptions fresh, copying cell styles from the template's header/division/total rows. The logo at B1 stays because rows 1-13 are untouched. Then add the **Walls** sheet and link each Div 0908 line on Summary to its wall type's SF on Walls (e.g. `=Walls!E8`). Then add the **Flooring** sheet and link each floor type's material and labor lines on Summary to its SF on Flooring. Then add the **ACT** sheet and link each ceiling type's material and labor lines on Summary to its SF on ACT. Then add the **Paint** sheet (single Summary line), the **Plumbing** tab and the remaining trade tabs; link their Summary lines and insert the marked-up drawings on every trade tab.
- Use real Excel formulas, not hard-coded results. Recalculate (LibreOffice headless) and check for #REF!/#VALUE! before delivering.
- File name: `<Project Name> - Takeoff.xlsx`. Save it into the project's `7. Estimating` folder on the user's computer (device_commit_files) and also send it in the chat. Never overwrite an existing file there; add a version number instead.

## 4b. Proven working steps (from the Bridgewater-Raritan practice run)

**A. Read the documents**
1. Copy plans, specs, addenda, `Project Info.docx` and `Estimating Template.xlsx` into a work folder with short names (plans.pdf, specs.pdf, add1.pdf, info.docx, template.xlsx).
2. Read `Project Info.docx` (python-docx) for owner, bid date, LDs, duration, bonds; fill rows 5–11.
3. Extract text with `pdftotext -layout` for the whole set and one file per page.
4. **Map every PDF page to its sheet number** from the drawing list on the title sheet and each page's title block. MEP sheets often write numbers differently (`P2.0` vs `P.2.0`) – search both; if a page has no text, render it and read the title block.
5. In the spec book read: Bid Form (00 41 00) for **alternates and unit prices**; 01 10 00 for scope, work by owner and owner-furnished items; the table of contents. Read every **addendum** in full, list which sheets it revises or adds, and use the addendum version of those sheets.
6. Use the **room schedule** on the finish plan (room no., area, perimeter, finishes) for flooring, ceilings and paint.

**B. Look at the drawings**
7. Render with `pdftoppm -r 50` for overview and `-r 90–110` cropped into quadrants for schedules, legends and details. Read the legends (construction, RCP, electrical symbols) before counting.
8. **MEP sheets are often vector-only (no searchable text)**: count visually from the rendering and say so.
9. Scale: at R dpi, 1/4"=1'-0" = R/4 px per ft; 1/16"=1'-0" = R/16 px per ft. Measure unlabeled runs/areas from pixel coordinates and mark them "scaled ±%".
10. Where the design repeats, count one typical room carefully, check any odd room (e.g. a larger one), then multiply; list which rooms were checked.

**C. Locate rooms for renderings**
11. Get room-tag positions with `pdftotext -bbox` (points; px = pt × dpi / 72).
12. Automatic room outlines (flood fill) fail because door openings connect rooms – define each room's rectangle by eye on a 50-dpi render, keep them in a dict (page + x0,y0,x1,y1), draw them all on one test image and check before use.
13. On RCP sheets mark each room with a colored circle + label at the tag position; on plans shade the room rectangle; on MEP sheets trace runs and number counted items.

**D. Build the workbook (openpyxl)**
14. Load the template, capture the styles of rows 13, 14, 15 and 68, then delete rows 14 to the end.
15. Build the trade tabs first (hard inputs blue, formulas black; Qty incl. waste `=ROUNDUP(D*(1+E),0)`).
16. Then write Summary: Net qty `='<Tab>'!D<row>`, Qty incl. waste `='<Tab>'!F<row>` (always quote sheet names). Division totals `=SUM(G{hdr}:INDEX(G:G,ROW()-1))`; grand total = sum of division total cells; alternates block below it, excluded.
17. Run `recalc.py` (it keeps the embedded images); confirm zero errors and check the image count with `unzip -l file.xlsx | grep -c media`.
18. Read back with `data_only=True` and check: floor-type SF = scheduled room SF; ceiling SF by type = room SF; paint codes sum to the paint total; Summary lines equal their tab values.

**E. Key Assumptions must include** scope (rooms in/out), addenda applied, scaled quantities and their accuracy, typical-room assumptions, items not quantified on drawings (carried LS), the electrical count summary, plumbing assumptions (sizes/insulation not legible), waste factors, and the RFI list (sheet conflicts, missing legends, missing trade drawings).

## 5. Check and deliver
- Spot-check the 5 largest quantities against the drawings; check that each wall type's SF on Summary matches the Walls tab, each floor type's SF matches the Flooring tab, each ceiling type's SF matches the ACT tab, the painting line matches the Paint tab, every trade tab's totals match its Summary lines and every trade tab has its drawings; and that the total formulas reference the right rows.
- Send the file, then give a short reply: which divisions have work, the number of line items, SF per wall type, SF per floor type, SF per ceiling type, the electrical count summary, and the top items to confirm. Don't recap every line.