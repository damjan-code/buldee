# Plumbing (from the plumbing takeoff skill)

Used by SKILL.md for all plumbing work. Section 0 of SKILL.md still applies: files are in `/mnt/session/uploads/job/`, never ask, one output file. On the site this is a **Plumbing** tab in the take off workbook (trade-tab columns **Item | Spec / tag | Basis | Net qty | Waste % | Qty incl. waste | Unit**, drawings in column I), plus its Div 22 lines on the Summary linked to that tab. Quantities only: no material prices, labor or mark up (the estimate prices it). Don't use the skill's own template, logo or disclaimers.

## Files to read
- Read the plumbing sheets (P-series), the plumbing fixture schedule, the risers, the enlarged toilet-room plans (A-500 type), the finish/equipment schedules for holding or special fixtures, and spec sections 22 05 xx, 22 07 00, 22 11 16, 22 13 16 and 22 40 00. Read every addendum and apply it.
- MEP sheets are often vector-only. If `pdftotext` finds no text, render with `pdftoppm` (50 dpi for an overview, 110-160 dpi crops for schedules) and read them visually. Say so in the notes.

## 2. Takeoff sections (one bold section header row each)
1. **Fixtures & equipment**: one row per fixture type with its tag and make/model from the fixture schedule. Count from the enlarged toilet-room plans and the plumbing plans (WC, urinal, lav, shower, sinks, security combo fixtures, eyewash, EWC/bottle filler, ice-maker boxes, hose bibbs, floor drains, water heater, expansion tank, recirc pump, mixing valves). Waste 0%.
2. **Piping by system, size and material**: sanitary (below slab / above), vent, condensate, domestic CW, HW and HWR, plus gas and storm if present. Measure on the plans at scale (at R dpi, 1/8"=1'-0" = R/8 px per ft) plus risers and drops. Mark runs as "scaled". Waste 10%.
3. **Fittings**: allowance of 1 per 8 LF for DWV and 1 per 6 LF for copper (formulas from the pipe rows), unless counted.
4. **Valves & specialties**: ball/isolation, balancing and check valves, cleanouts, water hammer arrestors, trap primers.
5. **Hangers & supports**: above-ground LF ÷ spacing (copper 6 ft, DWV 5 ft), as a formula.
6. **Insulation**: HW/HWR 1" and CW/condensate 1/2", LF from the pipe rows. Waste 10%.
7. **Other**: sleeves/firestop, connections to existing, cut & cap, camera scoping, testing & disinfection.
I (Qty incl. waste) = `=ROUNDUP(D*(1+E),0)`.
Below the sections, add a **Piping totals by system** table (Net LF and LF incl. waste).

## 5. Drawings
Insert the plumbing sheets used (sanitary plan, water plan, fixture schedule, water heater/pump schedules, enlarged toilet rooms, risers) as JPEG crops 700-1100 px wide in column I. Each image gets a dark header band with the sheet number and what was taken off.
