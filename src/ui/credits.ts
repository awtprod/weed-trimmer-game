/** Everything in the game that somebody else made. The CC BY licence requires this list to stay reachable by players. */
const S = 'https://sketchfab.com/3d-models/';
const DZ = 'Daniel Zhabotinsky';
export const MODELS: [title: string, by: string, url: string, used: string][] = [
  ['HUMMER H2', 'better_peter', `${S}5cd3ea8eb94c4f5597cc086b2df40e58`, 'the Denominator, under the armor'],
  ["80's American Sedan", DZ, `${S}892b2684fb37442299bfad9222cf331c`, 'traffic'],
  ['Generic sedan 2010', DZ, `${S}7fd6e15785fa4aa9bfd6e31eb7c97ba6`, 'traffic'],
  ["'80s Generic USA Station wagon", DZ, `${S}aa0becb6e854422596cac6b21bf79787`, 'traffic'],
  ["Lightbody Pickup '85", DZ, `${S}67beae18c3d24be68f9c8f0ec382d8e3`, 'traffic'],
  ['Generic 90s light pickup', DZ, `${S}6c48c94be8974dc7a5932f697c0ba68f`, 'traffic'],
  ["60's Classic American SUV", DZ, `${S}22015d1863d6455aa31cfd738b972c50`, 'chase tour SUVs'],
  ['Old Chevy van', DZ, `${S}09d718c9cf72401b8534d265a06a803f`, 'news and tour vans'],
  ["80's Generic police car", DZ, `${S}61766c1e6e1e4b2b803c174f33433a74`, 'county police'],
  ['Tractor', 'sheldon.bean', `${S}e9e844f2f9364044a181ce8f38a83dc3`, "Earl's tractor"],
  ['Truck W 900', 'perceval-66', `${S}37b10f9c92584dfdb3d1337697dc8843`, 'semis'],
  ['cow', 'rocket95', `${S}dfa314a5b6bb4ec6b3fdbdc2ab59cbad`, 'cows'],
];
export const creditsHtml = () => `<div class="cols credits"><div class="sign"><h3>Vehicles and cows</h3><p>All licensed <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>. Repainted, simplified and refitted for this game.</p><ul>${MODELS.map(([t, by, u, w]) => `<li><a href="${u}" target="_blank" rel="noopener">${t}</a> by ${by}, used for ${w}</li>`).join('')}</ul></div>
<div class="sign"><h3>People</h3><p>Everyone on screen, and how they move, comes from the <a href="https://github.com/microsoft/Microsoft-Rocketbox" target="_blank" rel="noopener">Microsoft Rocketbox</a> avatar library, copyright 2020 Microsoft (<a href="LICENSES.txt" target="_blank">MIT licence</a>), changed for this game.</p><h3 style="margin-top:22px">Trees and surfaces</h3><p>Trees grown with <a href="https://github.com/dgreenheck/ez-tree" target="_blank" rel="noopener">EZ-Tree</a>, copyright 2024 Daniel Greenheck (<a href="LICENSES.txt" target="_blank">MIT licence</a>). Brick, wood, road and ground photos from <a href="https://ambientcg.com/" target="_blank" rel="noopener">ambientCG</a> (CC0).</p><h3 style="margin-top:22px">Voices</h3><p>Every voice is synthetic. None is a recording or a copy of a real person.</p><h3 style="margin-top:22px">Not affiliated</h3><p>Back up! is a parody. Weed Trimmer and Mulch County are made up, and no storm chaser, car maker or broadcaster is connected with it. In a real tornado, get to shelter.</p></div></div>`;
