# Design

## Sources

- Tessendorf, [Interactive Water Surfaces](https://jtessen.people.clemson.edu/reports/papers_files/Interactive_Water_Surfaces.pdf) (iWave): waves on deep water need dispersion; a plain ripple grid, where all waves run equally fast, does not give a ship's wake.
- Yuksel, House, Keyser 2007, [Wave Particles](http://www.cemyuksel.com/research/waveparticles/waveparticles.pdf): waves add up without disturbing each other, but all particles run equally fast.
- Rabaud and Moisy 2013, [Ship wakes: Kelvin or Mach angle?](https://arxiv.org/pdf/1304.2653), and Darmon, Benzaquen, Raphaël 2014, [Kelvin wake pattern at large Froude numbers](https://arxiv.org/pdf/1309.6751): the visible wake gets narrower above a hull Froude number of about 0.5, and waves across the course vanish.
- Wallace, [WebGL Water](https://madebyevan.com/webgl-water/): the usual height-field simulation for games.

## Decisions

### D1: Tables from theory instead of a simulation

A dispersive simulation (iWave) needs 169 texture reads per cell and step and a grid that follows the boat, and it covers only that grid. Seen from the ship, a steady wake stands still, so it can be worked out once: Michell's thin-ship theory gives the waves of every strip of the hull, summed up over all wave directions. `tools/build-waves` writes the slopes for eight speeds of the rowing boat and for the three ships. The shader reads one table per ship and two for the boat, scaled to the present speed (lengths grow with its square).

Given up: waves do not bounce off banks or hulls, and the wake does not bend in curves.

### D2: Rings from the same theory

A blade leaves a dent of 13 cm radius. How it spreads is known exactly (Cauchy-Poisson problem, with surface tension), so one table over radius and time serves all splashes, puddles and, on a smaller scale, drips.

### D3: Strength

The shapes come from theory, the strength partly from looking at pictures: the boat's waves are drawn 3 times as steep, those of the ships at 0.65, because the ships are blunt, which the theory overrates. Slopes level off at 0.45, and steep crests turn white.

### D4: Reflection

The picture is read where the mirrored direction points (half of the way, because near things move less). Before, the shift was a fixed small number, which made the water look painted.

### D5: Foam

A tile of bubble walls, sorted by rank, so an amount of 0.3 covers 30 % of the water.
