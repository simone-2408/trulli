// Inquadrature osservate nei panorami Cycles. Angoli in gradi, da nord verso est.
// Ogni gruppo parte dalla vista più leggibile e si può percorrere in entrambi i sensi.
// [id, punto di osservazione, direzione, inclinazione, direzione in verticale]
const rooms = [
  ["Soggiorno", [
    ["PR01_Pranzo_Est", "Dalla sala da pranzo", 100, -9, 107],
    ["S01_Soglia_Veranda", "Soglia della veranda", 11, -9, 13],
    ["S02_Soggiorno_Centro", "La finestra sul giardino", 99, -10, 87],
    ["S03_Soggiorno_Arco", "Dall’arco", 118, -9, 124],
  ]],
  ["Sala da pranzo", [
    ["PR02_Pranzo_Tavola", "La tavola", -54, -9, -58],
    ["PR03_Pranzo_Nord", "Il camino e le librerie", -112, -9, -108],
    ["PR04_Pranzo_Camino", "Davanti al camino", -142, -10, -142],
  ]],
  ["Cucina", [
    ["CU01_Cucina_Ingresso", "Dal pranzo", -177, -9],
    ["CU02_Cucina_Isola", "L’isola", -77, -10, -91],
  ]],
  ["Ingresso dei trulli", [
    ["IN01_Ingresso_Sud", "La galleria", 3, -6],
    ["IN02_Ingresso_Scalini", "I gradini", 0, -7],
    ["C1_01_Trullo_Hub", "Sotto la volta", 12, -7, 18],
  ]],
  ["Studio", [["ST01_Studio", "Scrittoio e libreria", -44, -24, -60]]],
  ["Lavanderia", [
    ["L01_Lavanderia", "Lavello e lavatrici", 0, -20, 4],
    ["L02_Disimpegno_Servizi", "Disimpegno servizi", -15, -12, -15],
  ]],
  ["Bagno del soggiorno", [
    ["B11_01_Bagno_Soggiorno", "Gli scalini di pietra", 28, -29, 26],
    ["B11_02_Bagno_Soggiorno_Lavabo", "Lavabo e vista", -68, -16, -68],
  ]],
  ["Salone del camino", [
    ["C4_03_Portale_Est", "Dal portale", -83, -5],
    ["C4_01_Ingresso_Sud", "L’arco a sud", 8, -8, 5],
    ["C4_02_Salone_Centro", "Il focolare", -57, -6],
    ["C4_04_Focolare", "Davanti al focolare", -85, -8, -85],
  ]],
  ["Ala notte", [
    ["DN01_Disimpegno_Sud", "Verso il salone", -162, -7, -152],
    ["DN02_Disimpegno_Nord", "Verso le camere", 3, -8, 5],
  ]],
  ["Camera di Mamma e Papà", [
    ["C8_01_Ingresso", "Dall’ingresso", -56, -7, -62],
    ["C8_02_Master_Centro", "La testiera", -67, -9, -72],
    ["C8_03_Lato_Nord", "Scrittoio e TV", 118, -9, 123],
    ["C8_04_Finestra", "Lato finestra", 142, -9, 142],
  ]],
  ["Guardaroba", [["GR01_Guardaroba", "Suite di Mamma e Papà", 3, -7]]],
  ["Camera di Federica", [
    ["C3_01_Ingresso", "Dall’ingresso", -106, -12, -104],
    ["C3_02_Camera_Centro", "Letto e scrittoio", -52, -13, -64],
    ["C3_03_Finestra", "Lato finestra", 36, -10, 36],
  ]],
  ["Camera di Simone", [
    ["C5_01_Ingresso", "Dall’ingresso", -111, -9, -102],
    ["C5_02_Camera_Centro", "Il letto e la porta del bagno", -54, -11, -48],
    ["C5_03_Soglia_Bagno", "Verso il bagno", 8, -12],
  ]],
  ["Bagno di Simone", [
    ["B18_01_BagnoSpa_Ingr", "Dalla camera", -14, -13, 5],
    ["B18_02_BagnoSpa_Doccia", "Doccia e finestra", -76, -7, -68],
    ["B18_03_BagnoSpa_Doccia_Interno", "Dentro la doccia", 12, -10, 12],
  ]],
  ["Camera di Giuseppe", [
    ["C7_02_Camera_Centro", "Le ceramiche", -54, -8, -60],
    ["C7_01_Ingresso", "Dall’ingresso", -9, -11, -15],
    ["C7_03_Lato_Nord", "Armadio e finestra", 108, -7, 119],
  ]],
  ["Bagno di Federica", [
    ["B13_01_Soglia", "Dalla camera", -167, -11],
    ["B13_02_Bagno_R13", "Lavabo e finestra", -106, -17],
    ["B13_03_Bagno_Doccia", "La doccia", 108, -10, 108],
  ]],
  ["Bagno di Mamma e Papà", [
    ["B22_01_BagnoMaster_Ingr", "Dalla camera", 31, -13, 39],
    ["B22_02_BagnoMaster_Centro", "Il lavabo", 84, -11, 80],
    ["B22_03_BagnoMaster_Doccia", "La doccia", -172, -11, -172],
  ]],
  ["Bagno di Giuseppe", [
    ["B24_01_BagnoOspiti_Ingr", "Dalla camera", 2, -16, -10],
    ["B24_02_BagnoOspiti_Centro", "La pila in pietra", -54, -14, -45],
    ["B24_03_BagnoOspiti_Doccia", "La doccia", 16, -12, 16],
  ]],
  ["Veranda", [
    ["P01_Veranda_Est", "Verso il soggiorno", 1, -6],
    ["V03_Veranda_Tavolo", "Tavolo al fresco", -12, -10, -18],
    ["V02_Veranda_Angolo", "Angolo arcate", 0, -7, -8],
    ["V01_Veranda_Salotto", "La cucina esterna", -56, -9, -62],
    ["V06_Cucina_Esterna", "Davanti alla cucina esterna", -82, -10, -82],
  ]],
  ["Solarium e piscina", [
    ["V04_Solarium_Piscina", "Pergola e piscina", 165, -13, 172],
    ["V07_Solarium_Lettini", "Lettini e vista villa", 18, -8, 18],
    ["V05_Bordo_Piscina", "Bordo piscina", -145, -14, -150],
  ]],
  ["Garage", [
    ["GAR01_Soglia", "Dalla veranda", -35, -13, -39],
    ["GAR02_Fianco", "Dal portone", 146, -18, 142],
  ]],
  ["Corte est", [["P02_CorteEst_C4", "Il portale", -88, -4]]],
];

export function prepareRooms(nodes) {
  const byId = new Map(nodes.map(n => [n.id, n]));
  const result = [];
  for (const [title, views] of rooms) {
    const points = [];
    for (const [id, detail, yaw, pitch, portraitYaw = yaw] of views) {
      const node = byId.get(id);
      if (!node) continue;
      Object.assign(node, { title, detail, yaw, pitch, portraitYaw });
      points.push(node);
    }
    if (points.length) result.push({ title, points });
  }
  for (const node of nodes) {
    if (!node.title) result.push({ title: node.label, points: [node] });
  }
  return result;
}
