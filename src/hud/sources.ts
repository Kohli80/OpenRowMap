import barlowLicence from '../../node_modules/@fontsource/barlow-semi-condensed/LICENSE?raw';
import earcutLicence from '../../node_modules/earcut/LICENSE?raw';
import { RECORDINGS } from '../sound/soundList';
import threeLicence from '../../node_modules/three/LICENSE?raw';

export interface Link {
  label: string;
  url?: string;
}

export interface Source {
  name: string;
  url?: string;
  by?: string;
  /** What the app uses it for. */
  use: string;
  licence?: Link;
  /** Credits as their owners ask for them, word for word. */
  credits?: string[];
  /** Words of the credits that their owner wants to be a link. */
  creditLink?: { label: string; url: string };
}

export interface SourceGroup {
  title: string;
  intro?: string;
  sources: Source[];
}

const CC_BY: Link = { label: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/deed.de' };
const CC0: Link = { label: 'CC0 1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/deed.de' };
const MIT: Link = { label: 'MIT', url: 'https://spdx.org/licenses/MIT.html' };
const GPL: Link = { label: 'GPL-3.0', url: 'https://www.gnu.org/licenses/gpl-3.0.html' };
const APACHE: Link = { label: 'Apache-2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0' };
const SENTINEL: Link = {
  label: 'Copernicus-Nutzungsbedingungen',
  url: 'https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice',
};

const texture = (asset: string, by: string, use: string): Source => ({
  name: `Poly Haven: ${asset}`,
  url: `https://polyhaven.com/a/${asset}`,
  by,
  use,
  licence: CC0,
});

const RECORDING_USE: Record<keyof typeof RECORDINGS, string> = {
  rowing: 'Eintauchen der Ruderblätter',
  rowingSlowly: 'Ausheben der Ruderblätter und Tropfen',
  waves: 'Plätschern am Boot',
  brook: 'Rauschen in der Fahrt',
  rain: 'Regen',
  gulls: 'Möwenrufe',
  shipHorn: 'Schiffshorn',
  linerHorn: 'Horn der Kreuzfahrtschiffe',
};

/**
 * Everything the app is made from or was built after. Whatever is newly used belongs here
 * (test/sources.test.ts checks route credits, surfaces and shipped libraries).
 */
export const SOURCE_GROUPS: SourceGroup[] = [
  {
    title: 'Karten, Gelände und Luftbilder',
    intro: 'Alle Daten wurden für die App zugeschnitten, umgerechnet, vereinfacht und miteinander verbunden.',
    sources: [
      {
        name: 'OpenStreetMap',
        url: 'https://www.openstreetmap.org/copyright',
        by: 'OpenStreetMap-Mitwirkende',
        use: 'Alle Strecken: Fluss und Ufer, Gebäude, Brücken, Straßen, Wege, Bäche und Wald, in London und Sydney auch das Bodenbild und einzelne Bäume. Die daraus abgeleiteten Kartendaten der App stehen ebenfalls unter der ODbL.',
        licence: { label: 'ODbL 1.0', url: 'https://opendatacommons.org/licenses/odbl/1-0/' },
        credits: ['© OpenStreetMap contributors (ODbL)'],
      },
      {
        name: 'basemap.at Orthofoto',
        url: 'https://basemap.at/',
        by: 'basemap.at',
        use: 'Donau: Luftbild des Bodens, Farben von Bäumen, Wänden und Dächern',
        licence: CC_BY,
        credits: ['Datenquelle: basemap.at (CC BY 4.0)'],
        creditLink: { label: 'basemap.at', url: 'https://basemap.at/' },
      },
      {
        name: 'Laserscan (ALS), Geländemodell 1 m',
        url: 'https://doi.org/10.48677/ec12896e-1ecd-47ad-8d48-44d236e383cc',
        by: 'BEV – Bundesamt für Eich- und Vermessungswesen, Stichtag 15.09.2025',
        use: 'Donau: Gelände in Flussnähe',
        licence: CC_BY,
        credits: ['Laserscan (Gelände, Bäume, Gebäudehöhen): © BEV – Bundesamt für Eich- und Vermessungswesen, ALS DSM/DTM (CC BY 4.0)'],
      },
      {
        name: 'Laserscan (ALS), Oberflächenmodell 1 m',
        url: 'https://doi.org/10.48677/5848e256-511d-452b-a74d-db758917a1e9',
        by: 'BEV – Bundesamt für Eich- und Vermessungswesen, Stichtag 15.09.2025',
        use: 'Donau: Höhen von Bäumen, Gebäuden, Brücken und Türmen',
        licence: CC_BY,
      },
      {
        name: 'Digitales Geländemodell (DGM) Österreich',
        url: 'https://www.data.gv.at/datasets/b5de6975-417b-4320-afdb-eb2a9e2a1dbf',
        by: 'geoland.at, offene Daten Österreichs',
        use: 'Donau: Gelände abseits des Flusses. Die Terrain Tiles haben es unter CC BY 3.0 AT übernommen, heute gilt CC BY 4.0.',
        licence: { label: 'CC BY 3.0 AT', url: 'https://creativecommons.org/licenses/by/3.0/at/deed.de' },
        credits: ['Elevation: © offene Daten Österreichs – Digitales Geländemodell (DGM) Österreich (CC BY 3.0 AT), via Terrain Tiles on AWS (Mapzen)'],
      },
      {
        name: 'LIDAR Composite DTM',
        url: 'https://environment.data.gov.uk/dataset/13787b9a-26a4-4775-8523-806d13af58fc',
        by: 'Environment Agency (England)',
        use: 'London: Höhen des Geländes',
        licence: { label: 'Open Government Licence v3.0', url: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/' },
        credits: [
          'Elevation: © Environment Agency copyright and/or database right 2015. All rights reserved. (Open Government Licence v3.0), via Terrain Tiles on AWS (Mapzen)',
        ],
      },
      {
        name: 'Terrain Tiles on AWS',
        url: 'https://registry.opendata.aws/terrain-tiles/',
        by: 'Mapzen / Tilezen',
        use: 'Donau und London: Sammlung, aus der die beiden vorigen Höhenmodelle geladen wurden',
        licence: { label: 'je nach Quelle', url: 'https://github.com/tilezen/joerd/blob/master/docs/attribution.md' },
      },
      {
        name: 'Høydedata, nationales Höhenmodell 1 m',
        url: 'https://www.kartverket.no/',
        by: 'Kartverket (norwegische Kartenbehörde)',
        use: 'Geirangerfjord: Gelände, Höhen von Bäumen und Häusern',
        licence: CC_BY,
        credits: ['Height data: © Kartverket (CC BY 4.0)'],
      },
      {
        name: 'Digital Elevation Model (DEM) 5 Metre Grid of Australia derived from LiDAR',
        url: 'https://www.ga.gov.au/',
        by: 'Geoscience Australia (australische Behörde für Geowissenschaften)',
        use: 'Sydney: Höhen des Geländes',
        licence: CC_BY,
        credits: ['Elevation: © Commonwealth of Australia (Geoscience Australia) 2015, Digital Elevation Model (DEM) 5 Metre Grid of Australia derived from LiDAR (CC BY 4.0)'],
      },
      {
        name: 'Copernicus Sentinel-2',
        url: 'https://registry.opendata.aws/sentinel-2-l2a-cogs/',
        by: 'Europäische Union, Copernicus / ESA; aufbereitet von Element 84',
        use: 'Geirangerfjord: Farben des Bodens, Aufnahmen vom 14. Juli 2026',
        licence: SENTINEL,
        credits: ['Contains modified Copernicus Sentinel data 2026'],
      },
      {
        name: 'Thames Bridge Heights',
        url: 'https://pla.co.uk/thames-bridge-heights',
        by: 'Port of London Authority',
        use: 'London: Durchfahrtshöhen der Brücken (nur die Zahlen)',
      },
      {
        name: 'Overpass API',
        url: 'https://overpass-api.de/',
        by: 'Roland Olbricht und Mitwirkende; Server von FOSSGIS e. V., Private.coffee und maps.mail.ru',
        use: 'Abfrage der OpenStreetMap-Daten beim Bauen der Strecken; die App selbst fragt nichts ab',
      },
      {
        name: 'Fehler in der Karte melden',
        url: 'https://www.openstreetmap.org/fixthemap',
        by: 'OpenStreetMap',
        use: 'Fehlt an der Strecke etwas oder ist es falsch eingezeichnet, lässt es sich hier verbessern.',
      },
    ],
  },
  {
    title: 'Texturen und Modelle',
    intro: 'Boote, Schiffe, Brücken, Sehenswürdigkeiten, Tiere und Fahrzeuge sind eigene Modelle.',
    sources: [
      texture('plastered_wall_04', 'Rob Tuytel', 'Putz'),
      texture('red_brick', 'Rob Tuytel', 'Ziegelmauern'),
      texture('concrete_layers_02', 'Rob Tuytel', 'Beton'),
      texture('sandstone_blocks_08', 'Rob Tuytel', 'Steinmauern'),
      texture('blue_metal_plate', 'Rob Tuytel', 'Stahl'),
      texture('box_profile_metal_sheet', 'Amal Kumar', 'Blechwände'),
      texture('wood_floor_deck', 'Dimitrios Savva', 'Holzdecks'),
      texture('clay_roof_tiles_02', 'Amal Kumar', 'Dachziegel'),
      {
        name: 'MakeHuman',
        url: 'https://github.com/makehumancommunity/makehuman',
        by: 'Data Collection AB, Joel Palmius, Jonas Hauquier, Manuel Bastioni',
        use: 'Körper, Skelett und Gewichte der rudernden Person; verändert und stark vereinfacht',
        licence: CC0,
      },
    ],
  },
  {
    title: 'Geräusche',
    intro: 'Die Schiffsmotoren sind berechnet. Alles andere sind Ausschnitte aus Aufnahmen, gefiltert und in der Lautstärke angeglichen.',
    sources: Object.entries(RECORDINGS).map(([id, r]) => ({ name: r.title, url: r.page, by: r.by, use: RECORDING_USE[id as keyof typeof RECORDINGS], licence: CC0 })),
  },
  {
    title: 'Fremder Programmcode in der App',
    intro: 'Die vollständigen Lizenztexte stehen am Ende dieser Seite.',
    sources: [
      {
        name: 'three.js',
        url: 'https://github.com/mrdoob/three.js',
        by: 'Copyright © 2010-2026 three.js authors',
        use: 'Zeichnet die 3D-Welt',
        licence: { label: 'MIT', url: 'https://github.com/mrdoob/three.js/blob/r187/LICENSE' },
      },
      {
        name: 'Barlow Semi Condensed',
        url: 'https://github.com/jpt/barlow',
        by: 'Copyright 2017 The Barlow Project Authors',
        use: 'Schrift der Menüs und Anzeigen',
        licence: { label: 'OFL 1.1', url: 'https://openfontlicense.org/' },
      },
      {
        name: 'earcut',
        url: 'https://github.com/mapbox/earcut',
        by: 'Copyright (c) 2026, Mapbox',
        use: 'Zerlegt Grundrisse und Dächer in Dreiecke',
        licence: { label: 'ISC', url: 'https://github.com/mapbox/earcut/blob/v3.2.5/LICENSE' },
      },
      {
        name: 'Rauschfunktion mit Ableitungen',
        url: 'https://iquilezles.org/articles/morenoise/',
        by: 'Copyright © Inigo Quilez',
        use: 'Kleine Wellen auf dem Wasser; an die App angepasst',
        licence: MIT,
      },
    ],
  },
  {
    title: 'Bluetooth-Protokolle der Rudergeräte',
    intro: 'Aus diesen Quellen stammen nur Kenntnisse über den Aufbau der Datenpakete, kein Programmcode.',
    sources: [
      {
        name: 'Fitness Machine Service',
        url: 'https://www.bluetooth.com/specifications/specs/fitness-machine-service/',
        by: 'Bluetooth SIG',
        use: 'FTMS Rudergerät und FTMS als Fahrrad',
      },
      {
        name: 'Cycling Power Service',
        url: 'https://www.bluetooth.com/specifications/specs/cycling-power-service/',
        by: 'Bluetooth SIG',
        use: 'Leistungsmesser',
      },
      {
        name: 'PM5 Communication Specification',
        url: 'https://www.concept2.com/support/software-development',
        by: 'Concept2',
        use: 'Concept2 PM5',
      },
      {
        name: 'Watts Calculator',
        url: 'https://www.concept2.com/training/watts-calculator',
        by: 'Concept2',
        use: 'Umrechnung zwischen Leistung und Tempo (P = 2,8 · v³)',
      },
      {
        name: 'qdomyos-zwift',
        url: 'https://github.com/cagnulein/qdomyos-zwift',
        by: 'cagnulein und Mitwirkende',
        use: 'iConsole+, FitShow und SmartRow; aufgezeichnete Pakete eines Odin R700 in den Tests des Projekts',
        licence: GPL,
      },
      {
        name: 'Open Rowing Monitor',
        url: 'https://github.com/JaapvanEkris/openrowingmonitor',
        by: 'Lars Berning, Jaap van Ekris und Mitwirkende',
        use: 'Nachgeschlagen zu FTMS und PM5',
        licence: GPL,
      },
      {
        name: 'PiRowFlo',
        url: 'https://github.com/inonoob/pirowflo',
        by: 'inonoob und Mitwirkende',
        use: 'Nachgeschlagen zu SmartRow und WaterRower',
        licence: GPL,
      },
    ],
  },
  {
    title: 'Literatur und Nachschlagewerke',
    intro: 'Daraus stammen Formeln, Verfahren und Anregungen.',
    sources: [
      { name: 'The Wave-Resistance of a Ship (1898)', url: 'https://zenodo.org/records/2365600', by: 'J. H. Michell', use: 'Wellen hinter Booten und Schiffen' },
      { name: 'Arbeiten zu Schiffswellen (1932)', by: 'T. H. Havelock', use: 'Wellen hinter Booten und Schiffen' },
      { name: 'Ship Wakes: Kelvin or Mach Angle? (2013)', url: 'https://arxiv.org/abs/1304.2653', by: 'M. Rabaud, F. Moisy', use: 'Öffnungswinkel der Heckwellen bei schneller Fahrt' },
      { name: 'Kelvin Wake Pattern at Large Froude Numbers (2014)', url: 'https://arxiv.org/abs/1309.6751', by: 'A. Darmon, M. Benzaquen, E. Raphaël', use: 'Form der Heckwellen bei schneller Fahrt' },
      {
        name: 'Real-time Realistic Ocean Lighting (2010)',
        url: 'https://inria.hal.science/inria-00443630',
        by: 'E. Bruneton, F. Neyret, N. Holzschuch',
        use: 'Spiegelung auf bewegtem Wasser',
      },
      { name: 'Interactive Water Surfaces', url: 'https://jtessen.people.clemson.edu/reports/papers_files/Interactive_Water_Surfaces.pdf', by: 'J. Tessendorf', use: 'Zum Vergleich der Verfahren für Wasserwellen gelesen' },
      { name: 'Wave Particles (2007)', url: 'https://www.cemyuksel.com/research/waveparticles/', by: 'C. Yuksel, D. H. House, J. Keyser', use: 'Zum Vergleich der Verfahren für Wasserwellen gelesen' },
      { name: 'WebGL Water (2011)', url: 'https://madebyevan.com/webgl-water/', by: 'Evan Wallace', use: 'Zum Vergleich der Verfahren für Wasserwellen angesehen', licence: MIT },
      { name: 'Artikel über Nebel und Licht', url: 'https://iquilezles.org/articles/', by: 'Inigo Quilez', use: 'Dunst und warme Schattenränder' },
      {
        name: 'GPU Gems 3, Kapitel 16: Vegetation in Crysis',
        url: 'https://developer.nvidia.com/gpugems/gpugems3/part-iii-rendering/chapter-16-vegetation-procedural-animation-and-shading-crysis',
        by: 'Tiago Sousa, Crytek',
        use: 'Licht, das durch Baumkronen scheint',
      },
      { name: 'Simple 3D Buildings', url: 'https://wiki.openstreetmap.org/wiki/Simple_3D_Buildings', by: 'OpenStreetMap-Wiki', use: 'Dachformen und Gebäudeteile', licence: { label: 'CC BY-SA 2.0', url: 'https://creativecommons.org/licenses/by-sa/2.0/deed.de' } },
      { name: 'Map Projections: A Working Manual (1987)', url: 'https://pubs.usgs.gov/publication/pp1395', by: 'J. P. Snyder, USGS', use: 'Umrechnung der Koordinaten' },
      { name: 'Transverse Mercator with an Accuracy of a Few Nanometers (2011)', url: 'https://arxiv.org/abs/1002.1417', by: 'C. F. F. Karney', use: 'Umrechnung der Koordinaten in Norwegen' },
      { name: 'Verfeinerung an der längsten Kante (1984)', by: 'M.-C. Rivara', use: 'Dreiecksnetze von Dächern und Wasser' },
      {
        name: 'Fotos und Artikel zu Sehenswürdigkeiten, Brücken und Schiffen',
        by: 'unter anderem Wikipedia',
        use: 'Nur als Vorlage für Formen, Maße und Farben angesehen; kein Bild und kein Text daraus ist in der App.',
      },
    ],
  },
  {
    title: 'Werkzeuge',
    intro: 'Damit wurde die App gebaut.',
    sources: [
      { name: 'Vite', url: 'https://vite.dev', use: 'Bauen der App', licence: MIT },
      { name: 'Vitest', url: 'https://vitest.dev', use: 'Automatische Tests', licence: MIT },
      { name: 'happy-dom', url: 'https://github.com/capricorn86/happy-dom', use: 'Tests der Bedienoberfläche', licence: MIT },
      { name: 'TypeScript', url: 'https://www.typescriptlang.org', use: 'Programmiersprache', licence: APACHE },
      { name: 'sharp', url: 'https://sharp.pixelplumbing.com', use: 'Bearbeiten und Packen der Bilder', licence: APACHE },
      { name: 'pngjs', url: 'https://github.com/pngjs/pngjs', use: 'Lesen der Höhenkacheln', licence: MIT },
      { name: 'OpenSpec', url: 'https://github.com/Fission-AI/OpenSpec', by: 'Fission-AI', use: 'Planen der Änderungen', licence: MIT },
      { name: 'threejs-skills', url: 'https://github.com/CloudAI-X/threejs-skills', by: 'CloudAI-X', use: 'Anleitungen zu three.js für Claude Code', licence: MIT },
      { name: 'threejs-game-skills', url: 'https://github.com/majidmanzarpour/threejs-game-skills', by: 'Majid Manzarpour', use: 'Anleitung zur Gestaltung von Spieloberflächen für Claude Code', licence: MIT },
      { name: 'game-ui-frontend', url: 'https://github.com/openai/plugins', by: 'OpenAI', use: 'Anleitung zur Gestaltung von Spieloberflächen für Claude Code', licence: MIT },
      { name: 'Claude Code', url: 'https://claude.com/claude-code', by: 'Anthropic', use: 'Hilfe beim Programmieren' },
    ],
  },
];

/** The terms of the MIT licence without its copyright line. */
const MIT_TERMS = threeLicence.slice(threeLicence.indexOf('Permission is hereby granted'));

/** These licences ask for their full text in every copy; the built files carry no notice of their own. */
export const LICENCE_TEXTS: Array<{ name: string; text: string }> = [
  { name: 'three.js (MIT)', text: threeLicence },
  { name: 'earcut (ISC)', text: earcutLicence },
  { name: 'Barlow Semi Condensed (OFL)', text: barlowLicence },
  { name: 'Rauschfunktion von Inigo Quilez (MIT)', text: `The MIT License\n\nCopyright © Inigo Quilez\n\n${MIT_TERMS}` },
];
