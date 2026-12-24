// Hover of a drone with APC 11x7 propellers, from the static measurements of that propeller (UIUC).
// Every rotor works alone in still air: no body, no wind, no reserve.
const DIAMETER = 0.2794; // m
const DENSITY = 1.225; // kg/m³
const GRAVITY = 9.81;
export const PACK = 180; // Wh per kg of battery
export const USED = 0.8; // part of the battery that is flown

// measured: [[rpm, CT, CP]]. Thrust in N and shaft power in W of one rotor, between two measured speeds.
function rotor(measured, i, f) {
  const [a, b] = [measured[i - 1], measured[i]];
  const [rpm, ct, cp] = a.map((v, k) => v + f * (b[k] - v));
  const n = rpm / 60;
  return { rpm, thrust: ct * DENSITY * n ** 2 * DIAMETER ** 4, power: cp * DENSITY * n ** 3 * DIAMETER ** 5 };
}

// The speed at which one rotor gives this thrust. range is "low" or "high" when no measured speed gives it.
function speed(measured, thrust) {
  const last = measured.length - 1;
  if (thrust < rotor(measured, 1, 0).thrust) return { range: "low" };
  if (thrust > rotor(measured, last, 1).thrust) return { range: "high" };
  let i = 1;
  while (rotor(measured, i, 1).thrust < thrust) i++;
  let [low, high] = [0, 1];
  for (let k = 0; k < 40; k++) {
    const middle = (low + high) / 2;
    if (rotor(measured, i, middle).thrust < thrust) low = middle;
    else high = middle;
  }
  return rotor(measured, i, (low + high) / 2);
}

// drone: mass without battery in kg, battery in Wh, number of rotors, efficiency of motor and electronics (0 to 1)
export function hover(measured, { mass, battery, rotors, efficiency }) {
  const total = mass + battery / PACK;
  const thrust = (total * GRAVITY) / rotors;
  const { rpm, power, range } = speed(measured, thrust);
  if (range) return { total, thrust, range };
  const electric = (rotors * power) / efficiency;
  return { total, thrust, rpm, electric, minutes: ((battery * USED) / electric) * 60 };
}
