# Roofing (from the roofing takeoff skill)

Used by SKILL.md for all roofing work. Section 0 of SKILL.md still applies: files are in `/mnt/session/uploads/job/`, never ask, one output file. On the site this is a **Roofing** tab in the take off workbook (trade-tab columns **Item | Spec / tag | Basis | Net qty | Waste % | Qty incl. waste | Unit**, Qty incl. waste `=ROUNDUP(D*(1+E),0)`), plus its Div 07 lines on the Summary linked to that tab. Quantities only: no material prices, labor or mark up (the estimate prices it).

Everything here is **Division 07 - Thermal & Moisture Protection**, including roof demolition and all wood associated with the roof (parapet nailers, roof-edge nailers, HVAC blocking/sleepers, cants, plywood sheathing). Never move roof demo to Div 02 or roof wood to Div 06.

## Files to read
- Read: roof plan(s) (A-1xx roof plan, often also on structural or MEP roof plans), roof demolition plan, roof details (edge, parapet, coping, curb, drain, penetration, expansion joint), tapered insulation plan, building sections/elevations for parapet heights, the mechanical roof plan (RTUs, curbs, exhaust fans, piping supports), plumbing roof drains/overflows, and spec sections 07 01 50 (roof prep/re-roofing), 07 22 00 (roof insulation), 07 31 13 (shingles), 07 41 13 (metal roof), 07 52 00 (mod-bit), 07 53 23 (EPDM), 07 54 23 (TPO), 07 62 00 (sheet metal flashing & trim), 07 71 00 (roof specialties), 07 72 00 (roof accessories / hatches), 07 92 00 (sealants), and 06 10 00 for roof blocking. Read the bid form for roofing alternates and unit prices (deck replacement per SF, wet insulation per SF). Read every addendum and apply it.
- If `pdftotext` finds no text, render with `pdftoppm` (50 dpi overview, 110-160 dpi crops for details and schedules) and read visually. Say so in the notes.

## 1. Measure the roof first
- Split the roof into areas by level and system (Roof A, B, C… or as tagged). For each area record: roof system, slope, plan SF, actual SF, perimeter LF, parapet LF and height, wall-flashing LF and height.
- Plan SF measured at scale (at R dpi, 1/8"=1'-0" = R/8 px per ft; 1/16"=1'-0" = R/16 px per ft). Mark as "scaled" unless dimensioned.

### Measurement point precision (from Damjan's PlanSwift videos: Roof Demo and Roof Install)
The videos show how every area is traced: zoomed in until each wall line is several pixels thick, with every click placed exactly on the corner. Follow the same standard in code:
1. **Zoom before placing any point.** Find corners on a 50-100 dpi overview, then place each point on a high-resolution crop of that corner: 300 dpi or more, or high enough that a drawn line is at least 6-10 px thick. Never place a point from the overview.
2. **The point goes on the corner itself.** A vertex is the intersection of the centerlines of the two lines that meet there. Find each line's center across its thickness (dark-pixel profile), extend both lines, and put the vertex where they cross. A vertex may be off that intersection by at most half a line width, which is about 1-2" at 1/8" scale. Never stop short of the corner or cut across it.
3. **Trace the roof-side line.** For areas bounded by parapets or walls, follow the inside face (the roof side) of the wall, the line the membrane meets. Never use the outside face or the wall centerline. Where a roof edge has no parapet, trace the roof edge line. Between roof areas, use the area or demo boundary line shown (keynote hatch edge, high/low side line, roof-area designation line).
4. **A point at every change of direction.** Every jog, notch, angled edge (for example the sloped edge in the install video) and inside corner gets its own vertex. No rounding or straightening of edges. Close each polygon on its first point.
5. **Area edges follow the drawn boundary exactly.** Demo areas follow the demo keynote / hatch boundaries on the roof demo plan, and new roof areas follow the roof area lines on the roof plan. Measure demo and new roof as separate polygons, even where they cover the same roof.
6. **Segment lengths like PlanSwift.** For each polygon, list every segment length in feet and inches (as the PlanSwift tooltip does, e.g. 15'-0 3/16") and the total perimeter LF and area SF. Keep the vertex list (sheet, pixel x,y at the stated dpi) in the notes so the trace can be rechecked.
7. **Corner check image.** For every roof area, make one check image with a small zoomed crop of each vertex, showing the point (small crosshair) sitting on the line intersection, numbered in trace order. Insert it on the Roofing tab after that area's highlighted drawing. If any point is visibly off the corner, move it and remeasure before going on.
8. **Check against dimensions.** Where the drawings give dimensions, compare scaled segment lengths to them. If they differ by more than 1%, fix the scale or the points before using the quantity. Use the dimensioned value where one exists, and mark the rest "scaled".
9. **Highlight colors from the videos:** roof demo areas in yellow, new roof installation areas in red, semi-transparent so the drawing shows through, with the traced edge drawn as a thin dark line.
10. **Same precision for lines and counts.** Linear items (coping, edge metal, flashing, gutters, masonry) start and end on the exact corner or end point the same way, and counted items (drains, curbs, hatches, penetrations) are marked on the symbol's center.
- Sloped roofs: actual SF = plan SF × pitch factor (3/12 1.031, 4/12 1.054, 5/12 1.083, 6/12 1.118, 7/12 1.158, 8/12 1.202, 9/12 1.250, 10/12 1.302, 12/12 1.414). Squares = SF ÷ 100.
- Low-slope membrane flashing SF = parapet/wall LF × (flashing height + 12" onto the field + over the top if wrapped), per the details.
- Build the **Roof areas by section** table from these numbers; the section rows below reference it with formulas.

## 3. Takeoff sections (one bold section header row each)
1. **Roof demolition**: tear-off by layer (membrane/shingles, insulation, cover board) in SF; remove flashing, coping, edge metal, gutters/downspouts (LF); remove/reinstall roof hatch, curbs, abandoned equipment (EA); disposal (dumpsters, tons or loads, with the SF-to-ton factor stated). Waste 0%.
2. **Deck repair & prep**: deck replacement allowance SF (from bid form unit price or spec %), wet insulation replacement allowance, priming, vapor retarder SF. Waste 5%.
3. **Roof wood (Div 07)**: parapet nailers and build-ups, roof-edge nailers (LF by size, number of plies per detail), HVAC blocking/sleepers, cant strips, plywood sheathing at parapets or roof (SF and sheets ÷ 32). Fasteners as an allowance. Waste 10%.
4. **Insulation & cover board**: each layer by type and thickness (polyiso, tapered polyiso, crickets/saddles, cover board) in SF and boards (÷ 32 for 4x8, ÷ 16 for 4x4); tapered system as SF by average thickness, or the manufacturer's layout if given; fasteners & plates (per spec pattern, field/perimeter/corner zones) or adhesive (SF per gallon/canister). Waste 5%.
5. **Membrane system**: field membrane SF (roof actual SF) and rolls; base/ply/cap sheets for built-up or mod-bit; flashing membrane SF; seam tape/primer, bonding adhesive, walkway pads LF/SF. Shingle roofs instead: shingles in squares (bundles = squares × 3), underlayment, ice & water shield (eaves, valleys, penetrations), starter strip, ridge/hip cap, ridge vent LF. Metal roofs: panels SF, clips, closures, trim. Waste 10% (shingles 10-15% for hips/valleys).
6. **Sheet metal & flashing**: coping LF, edge metal/drip edge/gravel stop LF, counterflashing and reglet LF, step and valley flashing, expansion joint covers, gutters and downspouts LF, scuppers and conductor heads EA. Material and gauge/finish from 07 62 00. Waste 10%.
7. **Penetrations & accessories**: pipe boots, pitch pans, prefab curb flashings, new curbs, roof drains and overflow drains (and drain rings/clamps), roof hatch with safety rail, pipe supports, sealants (LF), safety/fall protection items if in roofing scope.
8. **Other**: masonry work at the roof (parapet rebuild or repointing SF/LF, masonry caps and stone coping LF, chimney repairs, brick/block replacement EA or SF, wall cuts for reglets or scuppers), manufacturer NDL warranty, inspections/core cuts/infrared survey, temporary roofing and protection, crane/hoisting, permits if listed. Items with no material carry $0 with a note.

## 6. Highlighted drawings (required for everything measured)
Every quantity on the Roofing tab must be traceable to a highlighted drawing. Nothing measured or counted goes in without being highlighted on a drawing image. Render sheets with `pdftoppm` (110-160 dpi for the images; points are placed at the higher resolution in section 1), mark up with PIL (semi-transparent fills, bold lines, circled and numbered counts), save as JPEG crops 700-1100 px wide (quality about 72), and insert them on the Roofing tab with a caption cell above each.

Make a separate highlighted image (or set of images) for each of these, with a dark header band naming the sheet number and what was taken off:
1. **Roof demo takeoff** (yellow): every tear-off area shaded per layer/area and labeled with SF; removed flashing, coping, edge metal, gutters and downspouts traced and labeled with LF; removed hatches, curbs and abandoned equipment circled and numbered.
2. **New roof installation takeoff** (red): each roof area shaded and labeled with tag, system and SF; tapered insulation, crickets and saddles shown; wall and parapet flashing traced with LF and height.
3. **Coping and sheet metal**: coping, edge metal / drip edge / gravel stop, counterflashing and reglets, expansion joints, gutters and downspouts traced in their own colors and labeled with LF; scuppers and conductor heads circled and numbered.
4. **Penetrations and ports**: roof drains, overflow drains, scuppers, pipe penetrations / pipe portals, vents, pitch pans and pipe boots circled and numbered, with the count written on the image.
5. **Roof hatches, curbs and accessories**: roof hatches and safety rails, new and existing curbs (RTUs, exhaust fans), pipe supports, walkway pads, and fall protection items circled or outlined and numbered.
6. **Roof wood**: parapet nailers, roof-edge nailers, HVAC blocking/sleepers, cants and plywood sheathing traced and labeled with LF/SF.
7. **Masonry work**: parapet rebuild and repointing areas shaded with SF, masonry caps and stone coping traced with LF, chimney and brick/block repairs outlined and labeled.
8. **Anything else measured**: any other line on the tab gets highlighted the same way on the sheet it came from.
9. **Corner check images** for each roof area (section 1, point precision step 7).

Rules for every image:
- Use one fixed color per category across all images, and add a small color legend to each image.
- Write the quantity and unit on the image next to each highlighted item ("Roof A - TPO - 4,250 SF", "Coping 312 LF", "RD-3").
- Counted items are numbered in sequence, and the image's total count matches the Net qty on the tab.
- In the Roofing tab, each line's Basis column (C) names the image that shows it (for example "see image 3 - Coping").
- If a quantity comes from a detail or note rather than the plan, highlight the detail or note on its crop.
- Check before delivering: every line with a quantity has a highlighted image, and the totals written on the images match the tab.

## Checks before saving
Every roof area has a corner check image with every point on its corner; roof areas table SF = field membrane SF; insulation SF per layer = roof SF; demo SF matches the demo plan; coping + edge LF = roof perimeter; every quantity line has a highlighted drawing image and the totals on the images match the tab. Put wet insulation / deck allowances, warranty type and missing details under KEY ASSUMPTIONS.
