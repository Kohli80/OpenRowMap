import barlowLicence from '../../node_modules/@fontsource/barlow-semi-condensed/LICENSE?raw';
import earcutLicence from '../../node_modules/earcut/LICENSE?raw';
import gpl from '../../LICENSE?raw';
import { language, t } from '../i18n';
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

/** Creative Commons explains its licences in many languages. */
const deed = (label: string, path: string): Link => ({ label, url: `https://creativecommons.org/${path}/deed.${language() === 'zh' ? 'zh-hans' : language()}` });
const ccBy = () => deed('CC BY 4.0', 'licenses/by/4.0');
const cc0 = () => deed('CC0 1.0', 'publicdomain/zero/1.0');
const MIT: Link = { label: 'MIT', url: 'https://spdx.org/licenses/MIT.html' };
export const GPL: Link = { label: 'GPL-3.0', url: 'https://www.gnu.org/licenses/gpl-3.0.html' };
const APACHE: Link = { label: 'Apache-2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0' };
const sentinel = (): Link => ({
  label: t('Copernicus-Nutzungsbedingungen', 'Copernicus terms of use'),
  url: 'https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice',
});

const texture = (asset: string, by: string, use: string): Source => ({
  name: `Poly Haven: ${asset}`,
  url: `https://polyhaven.com/a/${asset}`,
  by,
  use,
  licence: cc0(),
});

const recordingUse = (): Record<keyof typeof RECORDINGS, string> => ({
  rowing: t('Eintauchen der Ruderblätter', 'Blades entering the water'),
  rowingSlowly: t('Ausheben der Ruderblätter und Tropfen', 'Blades leaving the water, and drips'),
  waves: t('Plätschern am Boot', 'Lapping at the boat'),
  brook: t('Rauschen in der Fahrt', 'Rushing water under way'),
  rain: t('Regen', 'Rain'),
  gulls: t('Möwenrufe', 'Calls of gulls'),
  shipHorn: t('Schiffshorn', 'Ship’s horn'),
  linerHorn: t('Horn der Kreuzfahrtschiffe', 'Horn of the cruise ships'),
});

/**
 * Everything the app is made from or was built after. Whatever is newly used belongs here
 * (test/sources.test.ts checks route credits, surfaces and shipped libraries).
 */
export const sourceGroups = (): SourceGroup[] => [
  {
    title: t('Karten, Gelände und Luftbilder', 'Maps, terrain and aerial pictures'),
    intro: t('Alle Daten wurden für die App zugeschnitten, umgerechnet, vereinfacht und miteinander verbunden.', 'All data were cropped, converted, simplified and combined for the app.'),
    sources: [
      {
        name: 'OpenStreetMap',
        url: 'https://www.openstreetmap.org/copyright',
        by: t('OpenStreetMap-Mitwirkende', 'OpenStreetMap contributors'),
        use: t('Alle Strecken: Fluss und Ufer, Gebäude, Brücken, Straßen, Wege, Bäche und Wald, in London und Sydney auch das Bodenbild und einzelne Bäume. Die daraus abgeleiteten Kartendaten der App stehen ebenfalls unter der ODbL.', 'All routes: river and banks, buildings, bridges, roads, paths, streams and woods, in London and Sydney also the picture of the ground and single trees. The map data of the app that are derived from it are under the ODbL as well.'),
        licence: { label: 'ODbL 1.0', url: 'https://opendatacommons.org/licenses/odbl/1-0/' },
        credits: ['© OpenStreetMap contributors (ODbL)'],
      },
      {
        name: t('basemap.at Orthofoto', 'basemap.at orthophoto'),
        url: 'https://basemap.at/',
        by: 'basemap.at',
        use: t('Donau: Luftbild des Bodens, Farben von Bäumen, Wänden und Dächern', 'Danube: aerial picture of the ground, colours of trees, walls and roofs'),
        licence: ccBy(),
        credits: ['Datenquelle: basemap.at (CC BY 4.0)'],
        creditLink: { label: 'basemap.at', url: 'https://basemap.at/' },
      },
      {
        name: t('Laserscan (ALS), Geländemodell 1 m', 'Laser scan (ALS), terrain model 1 m'),
        url: 'https://doi.org/10.48677/ec12896e-1ecd-47ad-8d48-44d236e383cc',
        by: t('BEV – Bundesamt für Eich- und Vermessungswesen, Stichtag 15.09.2025', 'BEV – Bundesamt für Eich- und Vermessungswesen (Austria), as of 15 September 2025'),
        use: t('Donau: Gelände in Flussnähe', 'Danube: terrain near the river'),
        licence: ccBy(),
        credits: ['Laserscan (Gelände, Bäume, Gebäudehöhen): © BEV – Bundesamt für Eich- und Vermessungswesen, ALS DSM/DTM (CC BY 4.0)'],
      },
      {
        name: t('Laserscan (ALS), Oberflächenmodell 1 m', 'Laser scan (ALS), surface model 1 m'),
        url: 'https://doi.org/10.48677/5848e256-511d-452b-a74d-db758917a1e9',
        by: t('BEV – Bundesamt für Eich- und Vermessungswesen, Stichtag 15.09.2025', 'BEV – Bundesamt für Eich- und Vermessungswesen (Austria), as of 15 September 2025'),
        use: t('Donau: Höhen von Bäumen, Gebäuden, Brücken und Türmen', 'Danube: heights of trees, buildings, bridges and towers'),
        licence: ccBy(),
      },
      {
        name: t('Digitales Geländemodell (DGM) Österreich', 'Digital terrain model (DGM) of Austria'),
        url: 'https://www.data.gv.at/datasets/b5de6975-417b-4320-afdb-eb2a9e2a1dbf',
        by: t('geoland.at, offene Daten Österreichs', 'geoland.at, open data of Austria'),
        use: t('Donau: Gelände abseits des Flusses. Die Terrain Tiles haben es unter CC BY 3.0 AT übernommen, heute gilt CC BY 4.0.', 'Danube: terrain away from the river. The Terrain Tiles took it over under CC BY 3.0 AT; today CC BY 4.0 applies.'),
        licence: deed('CC BY 3.0 AT', 'licenses/by/3.0/at'),
        credits: ['Elevation: © offene Daten Österreichs – Digitales Geländemodell (DGM) Österreich (CC BY 3.0 AT), via Terrain Tiles on AWS (Mapzen)'],
      },
      {
        name: 'LIDAR Composite DTM',
        url: 'https://environment.data.gov.uk/dataset/13787b9a-26a4-4775-8523-806d13af58fc',
        by: 'Environment Agency (England)',
        use: t('London: Höhen des Geländes', 'London: heights of the terrain'),
        licence: { label: 'Open Government Licence v3.0', url: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/' },
        credits: [
          'Elevation: © Environment Agency copyright and/or database right 2015. All rights reserved. (Open Government Licence v3.0), via Terrain Tiles on AWS (Mapzen)',
        ],
      },
      {
        name: 'Terrain Tiles on AWS',
        url: 'https://registry.opendata.aws/terrain-tiles/',
        by: 'Mapzen / Tilezen',
        use: t('Donau und London: Sammlung, aus der die beiden vorigen Höhenmodelle geladen wurden', 'Danube and London: collection from which the two height models above were loaded'),
        licence: { label: t('je nach Quelle', 'depends on the source'), url: 'https://github.com/tilezen/joerd/blob/master/docs/attribution.md' },
      },
      {
        name: t('Høydedata, nationales Höhenmodell 1 m', 'Høydedata, national height model 1 m'),
        url: 'https://www.kartverket.no/',
        by: t('Kartverket (norwegische Kartenbehörde)', 'Kartverket (Norwegian mapping authority)'),
        use: t('Geirangerfjord: Gelände, Höhen von Bäumen und Häusern', 'Geirangerfjord: terrain, heights of trees and houses'),
        licence: ccBy(),
        credits: ['Height data: © Kartverket (CC BY 4.0)'],
      },
      {
        name: 'Digital Elevation Model (DEM) 5 Metre Grid of Australia derived from LiDAR',
        url: 'https://www.ga.gov.au/',
        by: t('Geoscience Australia (australische Behörde für Geowissenschaften)', 'Geoscience Australia (Australian agency for geoscience)'),
        use: t('Sydney: Höhen des Geländes', 'Sydney: heights of the terrain'),
        licence: ccBy(),
        credits: ['Elevation: © Commonwealth of Australia (Geoscience Australia) 2015, Digital Elevation Model (DEM) 5 Metre Grid of Australia derived from LiDAR (CC BY 4.0)'],
      },
      {
        name: 'Copernicus Sentinel-2',
        url: 'https://registry.opendata.aws/sentinel-2-l2a-cogs/',
        by: t('Europäische Union, Copernicus / ESA; aufbereitet von Element 84', 'European Union, Copernicus / ESA; prepared by Element 84'),
        use: t('Geirangerfjord: Farben des Bodens, Aufnahmen vom 14. Juli 2026', 'Geirangerfjord: colours of the ground, pictures of 14 July 2026'),
        licence: sentinel(),
        credits: ['Contains modified Copernicus Sentinel data 2026'],
      },
      {
        name: 'Thames Bridge Heights',
        url: 'https://pla.co.uk/thames-bridge-heights',
        by: 'Port of London Authority',
        use: t('London: Durchfahrtshöhen der Brücken (nur die Zahlen)', 'London: clearances of the bridges (only the figures)'),
      },
      {
        name: 'Overpass API',
        url: 'https://overpass-api.de/',
        by: t('Roland Olbricht und Mitwirkende; Server von FOSSGIS e. V., Private.coffee und maps.mail.ru', 'Roland Olbricht and contributors; servers of FOSSGIS e. V., Private.coffee and maps.mail.ru'),
        use: t('Abfrage der OpenStreetMap-Daten beim Bauen der Strecken; die App selbst fragt nichts ab', 'Queries of the OpenStreetMap data when the routes are built; the app itself queries nothing'),
      },
      {
        name: t('Fehler in der Karte melden', 'Report a mistake in the map'),
        url: 'https://www.openstreetmap.org/fixthemap',
        by: 'OpenStreetMap',
        use: t('Fehlt an der Strecke etwas oder ist es falsch eingezeichnet, lässt es sich hier verbessern.', 'If something along the route is missing or drawn wrongly, it can be corrected here.'),
      },
    ],
  },
  {
    title: t('Texturen und Modelle', 'Textures and models'),
    intro: t('Boote, Schiffe, Brücken, Sehenswürdigkeiten, Tiere und Fahrzeuge sind eigene Modelle.', 'Boats, ships, bridges, sights, animals and vehicles are models made for this app.'),
    sources: [
      texture('plastered_wall_04', 'Rob Tuytel', t('Putz', 'Plaster')),
      texture('red_brick', 'Rob Tuytel', t('Ziegelmauern', 'Brick walls')),
      texture('concrete_layers_02', 'Rob Tuytel', t('Beton', 'Concrete')),
      texture('sandstone_blocks_08', 'Rob Tuytel', t('Steinmauern', 'Stone walls')),
      texture('blue_metal_plate', 'Rob Tuytel', t('Stahl', 'Steel')),
      texture('box_profile_metal_sheet', 'Amal Kumar', t('Blechwände', 'Sheet metal walls')),
      texture('wood_floor_deck', 'Dimitrios Savva', t('Holzdecks', 'Wooden decks')),
      texture('clay_roof_tiles_02', 'Amal Kumar', t('Dachziegel', 'Roof tiles')),
      {
        name: 'MakeHuman',
        url: 'https://github.com/makehumancommunity/makehuman',
        by: 'Data Collection AB, Joel Palmius, Jonas Hauquier, Manuel Bastioni',
        use: t('Körper, Skelett und Gewichte der rudernden Person; verändert und stark vereinfacht', 'Body, skeleton and weights of the rower; changed and greatly simplified'),
        licence: cc0(),
      },
    ],
  },
  {
    title: t('Geräusche', 'Sounds'),
    intro: t('Die Schiffsmotoren sind berechnet. Alles andere sind Ausschnitte aus Aufnahmen, gefiltert und in der Lautstärke angeglichen.', 'The ships’ engines are computed. Everything else are excerpts from recordings, filtered and matched in volume.'),
    sources: Object.entries(RECORDINGS).map(([id, r]) => ({ name: r.title, url: r.page, by: r.by, use: recordingUse()[id as keyof typeof RECORDINGS], licence: cc0() })),
  },
  {
    title: t('Fremder Programmcode in der App', 'Code by others in the app'),
    intro: t('Die vollständigen Lizenztexte stehen am Ende dieser Seite.', 'The full licence texts are at the end of this page.'),
    sources: [
      {
        name: 'three.js',
        url: 'https://github.com/mrdoob/three.js',
        by: 'Copyright © 2010-2026 three.js authors',
        use: t('Zeichnet die 3D-Welt', 'Draws the 3D world'),
        licence: { label: 'MIT', url: 'https://github.com/mrdoob/three.js/blob/r187/LICENSE' },
      },
      {
        name: 'Barlow Semi Condensed',
        url: 'https://github.com/jpt/barlow',
        by: 'Copyright 2017 The Barlow Project Authors',
        use: t('Schrift der Menüs und Anzeigen', 'Typeface of the menus and displays'),
        licence: { label: 'OFL 1.1', url: 'https://openfontlicense.org/' },
      },
      {
        name: 'earcut',
        url: 'https://github.com/mapbox/earcut',
        by: 'Copyright (c) 2026, Mapbox',
        use: t('Zerlegt Grundrisse und Dächer in Dreiecke', 'Cuts ground plans and roofs into triangles'),
        licence: { label: 'ISC', url: 'https://github.com/mapbox/earcut/blob/v3.2.5/LICENSE' },
      },
      {
        name: t('Rauschfunktion mit Ableitungen', 'Noise function with derivatives'),
        url: 'https://iquilezles.org/articles/morenoise/',
        by: 'Copyright © Inigo Quilez',
        use: t('Kleine Wellen auf dem Wasser; an die App angepasst', 'Small waves on the water; adapted to the app'),
        licence: MIT,
      },
    ],
  },
  {
    title: t('Bluetooth-Protokolle der Rudergeräte', 'Bluetooth protocols of the rowing machines'),
    intro: t('Aus diesen Quellen stammen nur Kenntnisse über den Aufbau der Datenpakete, kein Programmcode.', 'Only knowledge of how the data packets are built comes from these sources, no code.'),
    sources: [
      {
        name: 'Fitness Machine Service',
        url: 'https://www.bluetooth.com/specifications/specs/fitness-machine-service/',
        by: 'Bluetooth SIG',
        use: t('FTMS Rudergerät und FTMS als Fahrrad', 'FTMS rowing machine and FTMS as a bike'),
      },
      {
        name: 'Cycling Power Service',
        url: 'https://www.bluetooth.com/specifications/specs/cycling-power-service/',
        by: 'Bluetooth SIG',
        use: t('Leistungsmesser', 'Power meters'),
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
        use: t('Umrechnung zwischen Leistung und Tempo (P = 2,8 · v³)', 'Conversion between power and pace (P = 2.8 · v³)'),
      },
      {
        name: 'qdomyos-zwift',
        url: 'https://github.com/cagnulein/qdomyos-zwift',
        by: t('cagnulein und Mitwirkende', 'cagnulein and contributors'),
        use: t('iConsole+, FitShow und SmartRow; aufgezeichnete Pakete eines Odin R700 in den Tests des Projekts', 'iConsole+, FitShow and SmartRow; recorded packets of an Odin R700 in the tests of that project'),
        licence: GPL,
      },
      {
        name: 'Open Rowing Monitor',
        url: 'https://github.com/JaapvanEkris/openrowingmonitor',
        by: t('Lars Berning, Jaap van Ekris und Mitwirkende', 'Lars Berning, Jaap van Ekris and contributors'),
        use: t('Nachgeschlagen zu FTMS und PM5', 'Consulted on FTMS and PM5'),
        licence: GPL,
      },
      {
        name: 'PiRowFlo',
        url: 'https://github.com/inonoob/pirowflo',
        by: t('inonoob und Mitwirkende', 'inonoob and contributors'),
        use: t('Nachgeschlagen zu SmartRow und WaterRower', 'Consulted on SmartRow and WaterRower'),
        licence: GPL,
      },
    ],
  },
  {
    title: t('Literatur und Nachschlagewerke', 'Literature and reference works'),
    intro: t('Daraus stammen Formeln, Verfahren und Anregungen.', 'Formulas, methods and ideas come from these.'),
    sources: [
      { name: 'The Wave-Resistance of a Ship (1898)', url: 'https://zenodo.org/records/2365600', by: 'J. H. Michell', use: t('Wellen hinter Booten und Schiffen', 'Waves behind boats and ships') },
      { name: t('Arbeiten zu Schiffswellen (1932)', 'Papers on ship waves (1932)'), by: 'T. H. Havelock', use: t('Wellen hinter Booten und Schiffen', 'Waves behind boats and ships') },
      { name: 'Ship Wakes: Kelvin or Mach Angle? (2013)', url: 'https://arxiv.org/abs/1304.2653', by: 'M. Rabaud, F. Moisy', use: t('Öffnungswinkel der Heckwellen bei schneller Fahrt', 'Opening angle of the wake at high speed') },
      { name: 'Kelvin Wake Pattern at Large Froude Numbers (2014)', url: 'https://arxiv.org/abs/1309.6751', by: 'A. Darmon, M. Benzaquen, E. Raphaël', use: t('Form der Heckwellen bei schneller Fahrt', 'Shape of the wake at high speed') },
      {
        name: 'Real-time Realistic Ocean Lighting (2010)',
        url: 'https://inria.hal.science/inria-00443630',
        by: 'E. Bruneton, F. Neyret, N. Holzschuch',
        use: t('Spiegelung auf bewegtem Wasser', 'Reflections on moving water'),
      },
      { name: 'Interactive Water Surfaces', url: 'https://jtessen.people.clemson.edu/reports/papers_files/Interactive_Water_Surfaces.pdf', by: 'J. Tessendorf', use: t('Zum Vergleich der Verfahren für Wasserwellen gelesen', 'Read to compare methods for water waves') },
      { name: 'Wave Particles (2007)', url: 'https://www.cemyuksel.com/research/waveparticles/', by: 'C. Yuksel, D. H. House, J. Keyser', use: t('Zum Vergleich der Verfahren für Wasserwellen gelesen', 'Read to compare methods for water waves') },
      { name: 'WebGL Water (2011)', url: 'https://madebyevan.com/webgl-water/', by: 'Evan Wallace', use: t('Zum Vergleich der Verfahren für Wasserwellen angesehen', 'Looked at to compare methods for water waves'), licence: MIT },
      { name: t('Artikel über Nebel und Licht', 'Articles on fog and light'), url: 'https://iquilezles.org/articles/', by: 'Inigo Quilez', use: t('Dunst und warme Schattenränder', 'Haze and warm edges of shadows') },
      {
        name: t('GPU Gems 3, Kapitel 16: Vegetation in Crysis', 'GPU Gems 3, chapter 16: Vegetation in Crysis'),
        url: 'https://developer.nvidia.com/gpugems/gpugems3/part-iii-rendering/chapter-16-vegetation-procedural-animation-and-shading-crysis',
        by: 'Tiago Sousa, Crytek',
        use: t('Licht, das durch Baumkronen scheint', 'Light shining through treetops'),
      },
      { name: 'Simple 3D Buildings', url: 'https://wiki.openstreetmap.org/wiki/Simple_3D_Buildings', by: t('OpenStreetMap-Wiki', 'OpenStreetMap wiki'), use: t('Dachformen und Gebäudeteile', 'Shapes of roofs and parts of buildings'), licence: deed('CC BY-SA 2.0', 'licenses/by-sa/2.0') },
      { name: 'Map Projections: A Working Manual (1987)', url: 'https://pubs.usgs.gov/publication/pp1395', by: 'J. P. Snyder, USGS', use: t('Umrechnung der Koordinaten', 'Conversion of the coordinates') },
      { name: 'Transverse Mercator with an Accuracy of a Few Nanometers (2011)', url: 'https://arxiv.org/abs/1002.1417', by: 'C. F. F. Karney', use: t('Umrechnung der Koordinaten in Norwegen', 'Conversion of the coordinates in Norway') },
      { name: t('Verfeinerung an der längsten Kante (1984)', 'Refinement at the longest edge (1984)'), by: 'M.-C. Rivara', use: t('Dreiecksnetze von Dächern und Wasser', 'Triangle meshes of roofs and water') },
      {
        name: t('Fotos und Artikel zu Sehenswürdigkeiten, Brücken und Schiffen', 'Photographs and articles on sights, bridges and ships'),
        by: t('unter anderem Wikipedia', 'Wikipedia among others'),
        use: t('Nur als Vorlage für Formen, Maße und Farben angesehen; kein Bild und kein Text daraus ist in der App.', 'Looked at only as a guide to shapes, sizes and colours; no picture and no text from them is in the app.'),
      },
    ],
  },
  {
    title: t('Werkzeuge', 'Tools'),
    intro: t('Damit wurde die App gebaut.', 'The app was built with these.'),
    sources: [
      { name: 'Vite', url: 'https://vite.dev', use: t('Bauen der App', 'Building the app'), licence: MIT },
      { name: 'Vitest', url: 'https://vitest.dev', use: t('Automatische Tests', 'Automatic tests'), licence: MIT },
      { name: 'happy-dom', url: 'https://github.com/capricorn86/happy-dom', use: t('Tests der Bedienoberfläche', 'Tests of the user interface'), licence: MIT },
      { name: 'TypeScript', url: 'https://www.typescriptlang.org', use: t('Programmiersprache', 'Programming language'), licence: APACHE },
      { name: 'sharp', url: 'https://sharp.pixelplumbing.com', use: t('Bearbeiten und Packen der Bilder', 'Editing and packing the pictures'), licence: APACHE },
      { name: 'pngjs', url: 'https://github.com/pngjs/pngjs', use: t('Lesen der Höhenkacheln', 'Reading the height tiles'), licence: MIT },
      { name: 'OpenSpec', url: 'https://github.com/Fission-AI/OpenSpec', by: 'Fission-AI', use: t('Planen der Änderungen', 'Planning the changes'), licence: MIT },
      { name: 'threejs-skills', url: 'https://github.com/CloudAI-X/threejs-skills', by: 'CloudAI-X', use: t('Anleitungen zu three.js für Claude Code', 'Instructions on three.js for Claude Code'), licence: MIT },
      { name: 'threejs-game-skills', url: 'https://github.com/majidmanzarpour/threejs-game-skills', by: 'Majid Manzarpour', use: t('Anleitung zur Gestaltung von Spieloberflächen für Claude Code', 'Instructions on designing game interfaces for Claude Code'), licence: MIT },
      { name: 'game-ui-frontend', url: 'https://github.com/openai/plugins', by: 'OpenAI', use: t('Anleitung zur Gestaltung von Spieloberflächen für Claude Code', 'Instructions on designing game interfaces for Claude Code'), licence: MIT },
      { name: 'Claude Code', url: 'https://claude.com/claude-code', by: 'Anthropic', use: t('Hilfe beim Programmieren', 'Help with programming') },
    ],
  },
];

/** The terms of the MIT licence without its copyright line. */
const MIT_TERMS = threeLicence.slice(threeLicence.indexOf('Permission is hereby granted'));

/** These licences ask for their full text in every copy; the built files carry no notice of their own. */
export const licenceTexts = (): Array<{ name: string; text: string }> => [
  { name: 'OpenRowMap (GPL-3.0)', text: gpl },
  { name: 'three.js (MIT)', text: threeLicence },
  { name: 'earcut (ISC)', text: earcutLicence },
  { name: 'Barlow Semi Condensed (OFL)', text: barlowLicence },
  { name: t('Rauschfunktion von Inigo Quilez (MIT)', 'Noise function by Inigo Quilez (MIT)'), text: `The MIT License\n\nCopyright © Inigo Quilez\n\n${MIT_TERMS}` },
];
