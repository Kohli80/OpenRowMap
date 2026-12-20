/**
 * Rowing metrics as reported by a rower (FTMS Rower Data, or the simulator).
 * Every field is optional: a single notification only carries some of them,
 * and a field that was never reported is unavailable, not zero.
 */
export interface RowerMetrics {
  /** Strokes per minute (resolution 0.5). */
  strokeRate?: number;
  strokeCount?: number;
  /** Average strokes per minute (resolution 0.5). */
  avgStrokeRate?: number;
  /** Total distance in metres as counted by the rower's monitor. */
  totalDistance?: number;
  /** Instantaneous pace in seconds per 500 m. */
  pace?: number;
  /** Average pace in seconds per 500 m. */
  avgPace?: number;
  /** Instantaneous power in watts. */
  power?: number;
  avgPower?: number;
  /** Unitless resistance level as reported by the machine. */
  resistanceLevel?: number;
  /** Total expended energy in kcal. */
  totalEnergy?: number;
  /** Energy rate in kcal per hour. */
  energyPerHour?: number;
  /** Energy rate in kcal per minute. */
  energyPerMinute?: number;
  /** Heart rate in beats per minute. */
  heartRate?: number;
  /** Metabolic equivalent (resolution 0.1). */
  met?: number;
  /** Elapsed time in seconds as counted by the rower's monitor. */
  elapsedTime?: number;
  /** Remaining time in seconds (for programmed workouts). */
  remainingTime?: number;
}
