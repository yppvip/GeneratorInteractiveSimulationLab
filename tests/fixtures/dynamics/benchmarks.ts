/** Independent RK4 reference, 1 ms steps, 1 s disturbance and 30 s observation window. */
export const steady = {
  angleAt60s: 1570.9272264887964,
  gateOpening: 0.401286484340146,
  terminalPu: 0.79363673416765,
};

export const islandStep = {
  manual: { minimumHz: 49.02891737586, finalHz: 49.02891737586, peakGate: steady.gateOpening, peakFieldA: 100 },
  pid: { minimumHz: 47.80395471852, finalHz: 50.00000110528, peakGate: 0.5467278174, peakFieldA: 116.2222847515 },
  droop: { minimumHz: 49.22141920841, finalHz: 49.54636979067, peakGate: 0.5805186985, peakFieldA: 116.2231963388 },
};

export const gridStep = {
  initialAngle: 0.5403392807323448,
  peakAngle: 0.6834673294094181,
  minimumHz: 49.93840815980613,
  finalHz: 49.9989033797273,
  finalAngle: 0.6149385811550943,
  finalGridMW: 4.427861364813248,
};

// The overload reference uses a 10 µs RK4 step and interpolation at π/2.
export const trips = { lossOfSynchronismSeconds: 1.1703351021537065, overspeedSeconds: 6.1934 };
