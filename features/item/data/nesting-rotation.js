/* ================================================================
   巣づくり工房の週替わり（features/item/nesting-view.js が使う）。
   出典: Sky Planner（https://sky-planner.com/shop/nesting）の週替わりの表（2026-11-29時点）。
   ・毎週金曜（太平洋時間の0時＝日本時間16:00/17:00）に次の週へ入れ替わる。13週で一巡する。
   ・ANCHOR_PT（太平洋時間の日付）が第1週の始まり。週の番号は nestingWeekAt() で数える。
   ・c＝キャンドル、h＝ハート、ac＝星のキャンドル。並びはSky Plannerと同じ。
   ・運営が入れ替わりの順を変えることがあるので、ずれたらここを直す。
   ================================================================ */
export const NESTING_ANCHOR_PT = { year: 2026, month: 10, day: 9 };

// いつでも買える品
export const NESTING_PERMANENT = [
    { cat: 'large_placeable', id: 'large_placeable_055', c: 8 }, // Stone Small Bench
    { cat: 'large_placeable', id: 'large_placeable_057', h: 10 }, // Stone Armchair
    { cat: 'small_placeable', id: 'small_placeable_076', c: 10 }, // Stone Wall Shelf
    { cat: 'large_placeable', id: 'large_placeable_078', c: 10 }, // Stone Wide Cube
    { cat: 'large_placeable', id: 'large_placeable_069', h: 24 }, // Stone Single Bed
    { cat: 'small_placeable', id: 'small_placeable_085', c: 23 }, // Small Half Circle Rug
    { cat: 'small_placeable', id: 'small_placeable_094', ac: 33 }, // Mask Hanger
];

// 週ごとの品（配列の0番目が第1週）
export const NESTING_ROTATIONS = [
  [
    { cat: 'large_placeable', id: 'large_placeable_075', ac: 35 }, // Stone Oven
    { cat: 'large_placeable', id: 'large_placeable_079', c: 11 }, // Stone Tall Cube
  ],
  [
    { cat: 'large_placeable', id: 'large_placeable_129', c: 13 }, // Arles Bedroom Chair
    { cat: 'large_placeable', id: 'large_placeable_130', c: 14 }, // Arles Bedroom Table
    { cat: 'large_placeable', id: 'large_placeable_056', c: 16 }, // Stone Chair
    { cat: 'large_placeable', id: 'large_placeable_070', ac: 15 }, // Stone Tall Shelf
  ],
  [
    { cat: 'large_placeable', id: 'large_placeable_131', c: 6 }, // Arles Crate
    { cat: 'large_placeable', id: 'large_placeable_132', c: 22 }, // Arles Bedroom Bed
    { cat: 'large_placeable', id: 'large_placeable_059', c: 60 }, // Stone Bench
    { cat: 'large_placeable', id: 'large_placeable_066', c: 50 }, // Stone Desk
    { cat: 'small_placeable', id: 'small_placeable_078', c: 12 }, // Two Colors Pillow
    { cat: 'small_placeable', id: 'small_placeable_082', c: 13 }, // Small Solid Rug
  ],
  [
    { cat: 'large_placeable', id: 'large_placeable_133', c: 13 }, // Arles Console Table
    { cat: 'large_placeable', id: 'large_placeable_134', c: 8 }, // Arles Painting Set
    { cat: 'large_placeable', id: 'large_placeable_067', c: 45 }, // Stone Console Table
    { cat: 'small_placeable', id: 'small_placeable_079', c: 10 }, // Decor Folded Cloth
    { cat: 'small_placeable', id: 'small_placeable_083', c: 18 }, // Small Striped Rug
  ],
  [
    { cat: 'large_placeable', id: 'large_placeable_135', c: 11 }, // Arles Rocking Chair
    { cat: 'large_placeable', id: 'large_placeable_136', c: 12 }, // Arles Desk
    { cat: 'large_placeable', id: 'large_placeable_058', h: 33 }, // Stone Loveseat
    { cat: 'large_placeable', id: 'large_placeable_064', h: 18 }, // Stone Round Dining Table
    { cat: 'large_placeable', id: 'large_placeable_080', h: 12 }, // Stone Plant Stand
    { cat: 'small_placeable', id: 'small_placeable_084', h: 8 }, // Small Classic Rug
  ],
  [
    { cat: 'small_placeable', id: 'small_placeable_137', c: 14 }, // Arles Oil Lamp
    { cat: 'large_placeable', id: 'large_placeable_060', c: 25 }, // Stone Corner Sofa
    { cat: 'large_placeable', id: 'large_placeable_063', h: 23 }, // Stone Square Dining Table
    { cat: 'small_placeable', id: 'small_placeable_081', ac: 8 }, // Stone Wall Sconce
  ],
  [
    { cat: 'large_placeable', id: 'large_placeable_061', c: 20 }, // Stone Sofa Side
    { cat: 'large_placeable', id: 'large_placeable_065', h: 33 }, // Stone Long Dining Table
    { cat: 'large_placeable', id: 'large_placeable_071', h: 25 }, // Stone Small Bathtub
    { cat: 'small_placeable', id: 'small_placeable_086', c: 40 }, // Medium Solid Rug
  ],
  [
    { cat: 'large_placeable', id: 'large_placeable_076', c: 25 }, // Stone Kitchen Drawers
    { cat: 'large_placeable', id: 'large_placeable_068', ac: 28 }, // Stone Coffee Table
    { cat: 'large_placeable', id: 'large_placeable_081', ac: 16 }, // Stone Candle Light
    { cat: 'small_placeable', id: 'small_placeable_087', c: 50 }, // Medium Striped Rug
  ],
  [
    { cat: 'small_placeable', id: 'small_placeable_072', c: 25 }, // Stone Wall Pot Rack
    { cat: 'small_placeable', id: 'small_placeable_075', c: 10 }, // Stone Closed Box
    { cat: 'large_placeable', id: 'large_placeable_073', c: 40 }, // Stone Washstand
    { cat: 'small_placeable', id: 'small_placeable_088', h: 18 }, // Medium Diamonds Rug
  ],
  [
    { cat: 'large_placeable', id: 'large_placeable_057', h: 10 }, // Stone Armchair
    { cat: 'small_placeable', id: 'small_placeable_074', c: 10 }, // Stone Empty Box
    { cat: 'small_placeable', id: 'small_placeable_070', c: 30 }, // Stone Wall Mirror
    { cat: 'small_placeable', id: 'small_placeable_089', h: 20 }, // Medium Argyle Rug
  ],
  [
    { cat: 'small_placeable', id: 'small_placeable_073', c: 20 }, // Stone Wall Mug Rack
    { cat: 'small_placeable', id: 'small_placeable_071', c: 15 }, // Stone Wall Towel Rack
    { cat: 'small_placeable', id: 'small_placeable_090', c: 70 }, // Medium Circle Rug
  ],
  [
    { cat: 'large_placeable', id: 'large_placeable_077', c: 40 }, // Stone Kitchen Cabinet
    { cat: 'large_placeable', id: 'large_placeable_141', c: 9 }, // Stone Wide Cube (Horizontal) — 12週目の別アイテム（常設078とは別）
    { cat: 'small_placeable', id: 'small_placeable_080', ac: 6 }, // Stone Candle Holder
    { cat: 'small_placeable', id: 'small_placeable_091', c: 80 }, // Large Solid Rug
  ],
  [
    { cat: 'large_placeable', id: 'large_placeable_074', ac: 25 }, // Stone Kitchen Stove
    { cat: 'large_placeable', id: 'large_placeable_072', h: 45 }, // Stone Large Bathtub
    { cat: 'small_placeable', id: 'small_placeable_092', c: 90 }, // Large Circle Rug
  ],
];
