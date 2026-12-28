# Flooring, base, stairs and tile (from the flooring & tile takeoff skill)

Used by SKILL.md for every floor, base, stair finish, floor prep and tile quantity. Section 0 of SKILL.md still applies: files are in `/mnt/session/uploads/job/`, never ask, one output file. Write these lines into the take off's Summary (Div 09) and its **Flooring** and **Tile** tabs, not a separate file. No separate markup PDF or PDF package is saved; the takeoff markup images go into the tabs. Quantities only: leave prices blank.

## Step 1. Pull up every floor/tile drawing and spec
Drawings (use the addendum version of any revised sheet; map every PDF page to its sheet number):
- Finish plans and floor pattern / tile layout plans (accent pieces, borders, inlays, transitions).
- Room finish schedule / finish tags (floor, base, wall codes) and the finish legend / material schedule (product, size, color, notes such as "pre-cut", "custom cut").
- Floor details (transitions, saddles, thresholds, stair nosings, cove base, tile setting details).
- Interior elevations and enlarged toilet-room plans/elevations (for wall tile).
- Stair plans, sections and details.
- The general finish notes on the finish sheet (transition strips, marble saddles, etc.).

Specs (the spec book is large: extract text with `pdftotext -layout`, find the sections from the table of contents, read them in full):
- 09 05 61 Flooring Preparation (moisture / pH testing, remediation, patching).
- 03 54 00 Cast Underlayment (self-leveler used for remediation).
- 09 30 00 Tiling (tile types, trims, thresholds, setting method, grout type, sealant).
- 09 65 xx Resilient Flooring (LVT/VCT, rubber tile, base, stair treads/risers/stringers, accessories).
- 09 6x other floors, 09 67 / 09 97 23 sealers and coatings.
- Bid form for flooring alternates and unit prices.

From the specs record for each material: manufacturer/product, size, thickness, setting/adhesive method, accessories required (corners, end stops, stringers, edge strips, trims), and the **maintenance materials / attic stock** required (e.g. extra base 15 LF per type and color, stair materials 5%, tile 1% min 10 pcs).

**Spec vs drawing check:** list every floor/base/tile type on the drawings and the spec section that covers it. A product on the drawings with no spec coverage (e.g. LVT shown on drawings but 09 65 00 only specifies VCT), a product named in the spec but not on the drawings, or a spec standard that contradicts the product (e.g. rubber treads citing a vinyl standard) goes on the RFI list. Take the drawings' product for quantities.

## Step 2. Measure the floors with precision (the measuring-style video)
Measure each room the way the video does it in Bluebeam:
- Trace the room on the **inner line of the room walls**, point by point at every corner.
- Go around every column pilaster, wall jog, chase and door alcove (the door recess belongs to the room it opens into).
- Restrooms, closets and other rooms inside a room are cut out and measured as their own rooms.
- Pipe chases and column pockets with no room tag are left out.
- Measure to the center of the inner wall line (at 1/8" scale the line is about 1" thick; clicking its inside edge changes a classroom by about 5 SF).

### Corner precision (per the Dec 12, 2026 corner-measurement video)
Every corner is placed the way the video does it:
- **Scale first.** Set the sheet scale (e.g. 1/8" = 1'-0") and check it against a dimension string before the first point. Name the area by its floor type and use a solid fill so missed slivers show.
- **Zoom in on every corner before placing the point.** Zoom until the wall line is several pixels thick, line the crosshair up on both wall lines, and place the point exactly at their intersection on the inner wall face. Never place a corner from a zoomed-out view.
- **No corner is skipped or cut diagonally.** Every jog, pilaster, wall stub and door-jamb return is its own vertex, even very short ones (the video traces 6 3/4" and 7 5/8" returns). Segment lengths are resolved to 1/16". In the PDF method, never simplify the polygon: keep every vertex where a segment is 1/16" (0.005 ft) or longer, and make sure the gap-closing buffer does not round off or erase a jog.
- **Follow the finish boundary.** Where the floor finish changes (for example, tile at a restroom entry or vestibule), trace along the finish change line instead of the wall. At a door into a room with a different floor or no work, close the shape straight across the opening on the wall-face line.
- **Subtract what sits inside the floor.** Free-standing columns and piers, wall stubs and partitions inside the area, and patches of a different finish inside the area are each traced corner by corner at the same zoom and subtracted from the area (like Bluebeam/takeoff "Subtract from Section (P2P)"). In the PDF method, difference those polygons out of the room polygon. The "drop holes under 8 SF" rule applies only to column pockets inside walls, never to a column standing in the floor.
- **Check each closed area.** Zoom out and confirm the shading covers the whole floor, with no slivers left along walls and no overlap onto wall poche, door swings into other rooms or other finishes. Then zoom in on two or three corners to confirm the points sit on the wall-line intersections.

How to do it from the PDF (vector drawings, preferred):
1. Scale: points per foot = 72 x scale in inches (1/8"=1'-0" -> 9 pt/ft; 1/4" -> 18; 3/16" -> 13.5). Check against a dimension string.
2. With PyMuPDF (`pip install pymupdf shapely --break-system-packages`), take the wall poche fills (the gray wall fill color used on that sheet, e.g. 0.75 gray), union them with shapely and close tiny gaps (buffer +1.5 pt then -1.5 pt, mitre joins).
3. The holes (interiors) of the wall polygon are the rooms. Drop holes under 8 SF (column pockets). Match each hole to its room by the tag text inside it; label untagged holes from the construction plan.
4. Snap each edge to the centerline of the nearest parallel black wall line within ~1.3 pt, rebuild the polygon and take its area / (pt per ft)^2. Keep the polygon: its perimeter gives the base LF and its vertices give the base corners (Step 7).
5. Accent pieces (hexes, squares, borders): take each finish's fill by its legend swatch color; pieces drawn through clip paths come from `get_drawings(extended=True)` clip items. Intersect with the room polygon, record SF and piece count. Field material = room SF - accents.
6. Check: the rooms on a floor plus walls should land near the gross area on the title/code sheet.

If the sheet is scanned (no vectors), render at 300+ dpi and measure pixel coordinates at each inner wall corner the same way, and say so.

Make a verification image per floor like the video: each measured room shaded semi-transparent teal (or one color per floor type) with its SF, chases left white.

**Takeoff markup PDF (every floor type):** generate `Floor Takeoff Markups - <Project Name>.pdf` with one 17x11 landscape page per floor type (and per room/area when a floor type spans more than one plan view). On each page: place the drawing crop from the original vector PDF at full quality (PyMuPDF `show_pdf_page` with a clip), draw the measured polygon(s) over it as a semi-transparent fill in the floor type's color with a darker outline (holes and subtracted areas left clear, e.g. openings, columns, curbs, saddles; other finishes inside the area in orange), put a label with tag + SF on the area, and add a dark header band with the floor type, product, sheet number, scale and the measurement math (dimensions, deductions, net SF). Render each page to a PNG (about 96 dpi) for the workbook.

## Step 3. Stairs (stair video method)
- Count the treads and risers per flight from the stair plans/sections (tread lines on plan = nosings; risers = treads + 1 per flight). Use the section to confirm.
- Measure the **length of each step** (tread width, wall face to wall face or to the stringer/rail gap) on plan.
- Measure each **landing area** (mid landings and floor-level landings) with the Step 2 method.
- **Landing area goes to the flooring types** (e.g. RT-1 rubber tile, LVT-4) on the Flooring tab and Summary.
- **Linear footage goes to the stair materials**: treads LF = no. of treads x step length; risers LF = no. of risers x step length; nosings LF = treads (plus landing edges if separate nosing is detailed); **stringers LF** = sloped length of each flight per side where the spec calls for stringers (run and rise from the section: sqrt(run^2 + rise^2)) plus landing edges. List pieces by stock length (round the step length up to the stock tread size) and the stair adhesive / tread cement.
- Add the spec's extra stair material (e.g. 5%) as its own attic-stock line.
- The stair space under flights and under-stair areas: show the SF and say what finish (if any) the drawings give.

## Step 4. Compare drawing quantities with the measured ones
For every room, put the drawing quantity (room tag SF, finish schedule area, or any area/LF written on the drawings) next to the measured quantity, with the difference and the % match (measured / drawing).

## Step 5. 98% rule
- If measured is within 98-102% of the drawing quantity, continue with the **measured** quantity from Step 2.
- If outside 2%: re-measure that room, check for sheet conflicts (e.g. a wall drawn differently on the finish vs construction plan, a door opening counted into the room). If still outside, use the measured quantity, highlight the row yellow (FFF2CC), give the reason and list it as an RFI / item to confirm.
- Rooms with no drawing quantity: use measured and say "no tag".

## Step 6. Summary page (Estimating Template, Div 09 Finishes)
These are the take off's Div 09 floor and tile lines (the rest of the Summary is built as SKILL.md says). Lines, all linked to the tabs (`='Flooring'!F12`):
- **Floor prep**: moisture/pH testing (LS, by independent agency if the spec says so), self-leveler (SF and bags, always at 1/8" thick), patching.
- **Flooring**: per floor type a material line (tag + product, spec section, SF) and directly under it an installation-labor line (same SF). Accent pieces (pre-cut LVT etc.) get their own lines (SF and EA).
- **Cove base**: one line per base type in LF, with its labor line; premolded corners and end stops EA.
- **Stairs**: treads LF, risers LF, nosings LF, stringers LF, with labor; stair landings are inside their floor type.
- **Transitions & saddles**: transition/edge strips, reducers (EA and LF).
- **Sealed concrete / coatings** if any (SF).
- **Attic stock** lines required by the specs.
- **Tile - separate subsection** ("TILE" sub-header row): floor tile, wall tile, accent tile, cove base tile, bullnose/trim, marble thresholds, setting materials, grout, sealant, attic stock, each with labor lines.
- Division total and grand total formulas as in the template. Price Each, Mark up % and Price basis stay blank.

## Step 7. Flooring tab (all materials calculated)
Columns: **Item | Spec / tag | Basis | Net qty | Waste % | Qty incl. waste | Unit** (Qty incl. waste `=ROUNDUP(D*(1+E),0)`; hard inputs blue, formulas black).
One block per floor type (header row fill D9E1F2, bold: tag, product, size, color, spec):
- Room rows: room no./name | drawing SF | measured SF | % match | used SF.
- **Floor material** SF, plus cartons/boxes from the product carton size; accent pieces as EA and SF.
- **Glue / adhesive**: the adhesive type the spec / flooring manufacturer requires, gallons and pails from its data-sheet coverage (if not found use 1 gal per 150 SF for LVT and flag it).
- **Cove base** (by base type): LF = room polygon perimeter minus door openings (door widths from the door schedule; a door opening is deducted from both rooms it connects). Pieces/rolls by stock length. **Premolded outside corners** EA = the reflex (inward-pointing) vertices of the room polygon (pilasters, jogs); inside corners EA = the convex vertices if the base needs them; **end stops** EA = 2 per door opening (one each jamb) plus base ends at casework. Cove base adhesive (tubes at about 1 per 20 LF, or per data sheet). Note where casework interrupts base. Attic stock per spec (e.g. 15 LF per type/color) as its own line.
- **Transitions / edge strips**: one per door where the floor type changes (EA and LF = door width, located at the door centerline), material per spec (e.g. same material as flooring), plus exposed floor edges.
- **Floor prep**: moisture/pH testing (LS, number of test locations per spec if stated), self-leveler, primer, patching compound.
- **Self-leveler is always calculated at 1/8" thick**, whatever the drawings or specs say about build-up depth: SF x 1/8" = CF, then bags from the product's yield at 1/8" (e.g. Ardex K15 55 lb bag ~ 50 SF at 1/8"; if no data sheet, use 50 SF per bag and flag it). State "1/8 in. thick" in the Basis column. If the drawings call for deeper build-up or sloping to drains, keep the quantity at 1/8" and list the difference as an item to confirm.
- **Sealers/coatings** (e.g. FS-1): SF, gallons by coverage and number of coats.
- Last row of every block: Installation labor - <floor type>, SF.
- Stair block: landings (also counted in their floor type), treads, risers, nosings, stringers LF and pieces, adhesive, attic stock.
- Default waste: LVT/VCT 5-10%, rubber tile 5-10%, accent pre-cut pieces 0-5% (order whole pieces), base 5-10%, sealer 5%.
- At the bottom: **Floor type totals** table and the **Step 4 comparison table** (drawing vs measured, % match, flag).
- **Directly below every floor-type block** (after its installation-labor row), insert a caption row "TAKEOFF IMAGE - <tag> measured floor, <room> (Floor Takeoff Markups PDF, page N)" and then that floor type's highlighted markup image from the takeoff PDF, anchored in column A, about 760 px wide, with the rows under it reserved (15 pt each) so nothing overlaps. Build all formulas from row references (not fixed row numbers) so the inserted image rows never break links.
- Insert the finish legend / details / elevations used in column I (JPEG 700-1100 px, dark header band with sheet number and what was taken off).

## Steps 8-11. Tile (its own tab and its own Summary breakdown)
8. Check for wall tile of any kind (porcelain, ceramic, quartz, stone) on the finish schedule, legend, enlarged plans, interior elevations and spec 09 30 00.
9. Check for **accent tiles** (stripes, bands, patterns on elevations), **cove base tile**, and **bullnose / trim pieces** (top of wainscot, outside corners, openings), and which edges the spec gives to metal trim instead.
Tile tab, one block per tile type (floor tile, field wall tile, each accent tile, cove base tile, bullnose):
- Floor tile SF from Step 2 (rooms).
- Wall tile SF = tiled wall length x tile height from the elevations (full height or wainscot), minus doors and openings shown; accent tile SF / pieces counted from the elevation pattern and subtracted from the field tile.
- Cove base tile LF (perimeter minus doors), bullnose LF (wainscot top, outside corners, exposed edges), pieces by size.
10. Tile has its own separate breakdown on Summary (TILE subsection) and in this tab.
11. Also include in the Tile tab:
- **Marble saddles / thresholds**: one per doorway where tile floor ends, length = full door/frame opening width, size and finish from the spec (e.g. 6" x 1/2" honed, beveled both edges), EA and LF.
- **Setting materials by the spec's method** - read the TCNA method in 09 30 00: thin-set (dry-set / latex-portland, bags from tile size and trowel notch; if no data sheet: 50 lb bag per ~50 SF for large-format floor tile, ~80 SF for 4x8 wall tile) vs **mortar bed** (bed thickness x SF -> CF/CY of mortar or bags of mortar-bed mix, plus bond coat, and more labor) vs epoxy bond coat where indicated. Flag every coverage assumption.
- **Grout**: type per spec (standard cement vs epoxy where indicated; same manufacturer as setting materials), lbs/bags from tile size, joint width and depth (manufacturer grout calculator), plus grout sealer if specified.
- **Sealant**: silicone/urethane tile sealant LF at plumbing fixtures, changes in plane and control joints.
- **Edge trims** (e.g. Schluter, finish per spec): LF at open edges of wall tile, outside wall corners, tile-to-other-floor edges.
- Waterproofing / crack isolation membrane, cement board or underlayment if specified (SF).
- Attic stock per spec (e.g. 1% of each tile, min 10 pcs) as its own lines.
- Installation labor rows per tile type (floor SF, wall SF, base LF), noting mortar-bed vs thin-set.
- Default waste: tile 10% (15% for diagonal/patterned), accent tile 10-15%, trims 10%.
- Insert the tile elevations/plans used, with tile areas shaded per type. Each tile floor type (TF-1, TF-2, etc.) gets its highlighted takeoff image from the markup PDF directly below its block, the same as the Flooring tab.

## Checks to add under KEY ASSUMPTIONS / ITEMS TO CONFIRM
Spec vs drawing conflicts (RFIs), rooms outside the 98% rule, sheet conflicts, adhesive/thinset/mortar/grout coverage assumptions, floor prep allowances, waste factors, attic stock, items not on the drawings.
