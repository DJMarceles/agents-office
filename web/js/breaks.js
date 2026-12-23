// Agents Office · Indoor break areas: canteen (ground floor) and roof terrace (top floor).
// The spots in the garden are in garden.js. Everything here is atmosphere, not data.
const FACE_R = Math.PI / 2, FACE_BACK = Math.PI, FACE_FRONT = 0;

// Furniture someone can sit on; building.js draws it at the same sizes.
export const BAR_STOOLS = [-5.2, -3.9, -2.6, -1.3].map((x) => [x, -5.25]);
export const HIGH_TABLES = [[-4.4, -1.6], [-2.0, 1.2]];
export const LONG_TABLE = { x: -3.3, z: 5.2, len: 3.4, seats: [-4.4, -3.3, -2.2], off: 0.72 };
export const LOUNGERS = [[8.4, -4.6], [10.4, -4.6], [12.6, -4.6]];
export const TERRACE_TABLES = [[9.3, 0.5], [12.9, 0.5]];
export const stoolsAround = ([x, z], r, a0 = 0) => [0, 1, 2].map((s) => { const a = s / 3 * Math.PI * 2 + a0; return { x: x + Math.cos(a) * r, z: z + Math.sin(a) * r, rot: Math.atan2(-Math.cos(a), -Math.sin(a)) }; });

export function indoorSeats(floors) {
  const seats = [];
  const add = (area, floor, kind, x, z, rot, o = {}) => seats.push({ key: `br-${area}-${seats.length}`, area, floor, kind, x, z, rot, via: o.via || [], pose: o.pose || "sit", act: o.act || kind, y: o.y || 0, side: 0 });
  for (const [x, z] of BAR_STOOLS) add("canteen", 0, "coffee", x, z, FACE_BACK, { y: 0.3, via: [[-0.75, -4.4], [x, -4.4]] });
  HIGH_TABLES.forEach((t, i) => stoolsAround(t, 0.85, 0.4).forEach((s, k) => add("canteen", 0, k ? "coffee" : "lunch", s.x, s.z, s.rot, { y: 0.3, via: i ? [] : [[-0.75, -0.2], [s.x, -0.2]] })));
  for (const x of LONG_TABLE.seats) {
    add("canteen", 0, "lunch", x, LONG_TABLE.z - LONG_TABLE.off, FACE_FRONT);
    add("canteen", 0, "lunch", x, LONG_TABLE.z + LONG_TABLE.off, FACE_BACK, { via: [[-1.1, 2.95], [-1.1, 6.35], [x, 6.35]] });
  }
  const top = floors[floors.length - 1], up = top.index;
  if (top.xT != null) {
    for (const [x, z] of LOUNGERS) add("terrace", up, "sun", x, z + 0.65, FACE_FRONT, { pose: "lie", y: 0.42, via: [[11.1, 3.5], [11.1, -2.9], [x, -2.9]] });
    for (const t of TERRACE_TABLES) stoolsAround(t, 0.95).forEach((s, k) => add("terrace", up, k === 1 ? "lunch" : "coffee", s.x, s.z, s.rot, { y: 0.04, via: s.z < t[1] ? [[11.1, 3.5], [11.1, -0.9], [s.x, -0.9]] : [] }));
    add("terrace", up, "chat", top.xT + 1.3, -5.9, FACE_BACK, { pose: "stand" });
    add("terrace", up, "chat", 14.3, -2.4, FACE_R, { pose: "stand" });
  }
  if (top.kind === "war") for (const x of [-5.3, -4.3]) add("lounge", up, "lounge", x, 5.55, FACE_BACK, { y: 0.02 });
  return seats;
}
