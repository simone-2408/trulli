// Inquadrature osservate nei panorami Cycles. Angoli in gradi, da nord verso est.
// Ogni gruppo parte dalla vista più leggibile e si può percorrere in entrambi i sensi.
// [id, punto di osservazione, direzione, inclinazione, direzione in verticale]
const rooms = [
  ["Soggiorno", [
    ["PR01_Pranzo_Est", "Dalla sala da pranzo", 100, -9, 107],
    ["S01_Soglia_Veranda", "Soglia della veranda", 11, -9, 13],
    ["S02_Soggiorno_Centro", "La finestra sul giardino", 99, -10, 87],
    ["S03_Soggiorno_Arco", "Dall’arco", 151, -10, 145],
  ]],
  ["Sala da pranzo", [
    ["PR02_Pranzo_Tavola", "La tavola", -54, -9, -58],
    ["PR03_Pranzo_Nord", "Lato camino", -156, -11],
  ]],
  ["Cucina", [
    ["CU01_Cucina_Ingresso", "Dal pranzo", -177, -9],
    ["CU02_Cucina_Isola", "L’isola", -77, -10, -91],
  ]],
  ["Ingresso dei trulli", [
    ["IN01_Ingresso_Sud", "La galleria", 3, -6],
    ["IN02_Ingresso_Scalini", "I gradini", 0, -7],
    ["C1_01_Trullo_Hub", "Sotto la volta", 1, -6],
  ]],
  ["Studio", [["ST01_Studio", "Scrittoio e libreria", -48, -30, -70]]],
  ["Salone del camino", [
    ["C4_03_Portale_Est", "Dal portale", -83, -5],
    ["C4_01_Ingresso_Sud", "L’arco a sud", -17, -5, -24],
    ["C4_02_Salone_Centro", "Il focolare", -57, -6],
  ]],
  ["Ala notte", [
    ["DN01_Disimpegno_Sud", "Verso il salone", 158, -7, 162],
    ["DN02_Disimpegno_Nord", "Verso le camere", -72, -6],
  ]],
  ["Camera di Mamma e Papà", [
    ["C8_01_Ingresso", "Dall’ingresso", -56, -7, -62],
    ["C8_02_Master_Centro", "La testiera", -67, -9, -72],
    ["C8_03_Lato_Nord", "Scrittoio e TV", 118, -9, 123],
  ]],
  ["Guardaroba", [["GR01_Guardaroba", "Suite di Mamma e Papà", 3, -7]]],
  ["Camera di Federica", [
    ["C3_01_Ingresso", "Dall’ingresso", -58, -9, -64],
    ["C3_02_Camera_Centro", "Nicchia TV", 79, -15, 82],
  ]],
  ["Camera di Simone", [
    ["C5_01_Ingresso", "Dall’ingresso", -111, -9, -102],
    ["C5_02_Camera_Centro", "Armadio e TV", 73, -13, 75],
  ]],
  ["Camera di Giuseppe", [
    ["C7_02_Camera_Centro", "Le ceramiche", -54, -8, -60],
    ["C7_01_Ingresso", "Dall’ingresso", -9, -11, -15],
    ["C7_03_Lato_Nord", "Armadio e finestra", 108, -7, 119],
  ]],
  ["Bagno principale", [
    ["B18_01_BagnoSpa_Ingr", "Dall’ingresso", -74, -12, -68],
    ["B18_02_BagnoSpa_Doccia", "Doccia e nicchia", -88, -12],
  ]],
  ["Bagno di Federica", [
    ["B13_01_Soglia", "Dalla camera", -167, -11],
    ["B13_02_Bagno_R13", "Lavabo e finestra", -106, -17],
  ]],
  ["Bagno di Mamma e Papà", [
    ["B22_01_BagnoMaster_Ingr", "Dalla camera", 31, -13, 39],
    ["B22_02_BagnoMaster_Centro", "Il lavabo", 64, -14],
  ]],
  ["Bagno di Giuseppe", [
    ["B24_01_BagnoOspiti_Ingr", "Dalla camera", 17, -12],
    ["B24_02_BagnoOspiti_Centro", "Sotto l’oblò", 108, -32, 111],
  ]],
  ["Veranda", [
    ["P01_Veranda_Est", "Verso il soggiorno", 1, -6],
    ["V03_Veranda_Tavolo", "Tavolo al fresco", -12, -10, -18],
    ["V02_Veranda_Angolo", "Angolo arcate", 0, -7, -8],
    ["V01_Veranda_Salotto", "Salotto e uscita garage", -20, -10, -24],
  ]],
  ["Solarium e piscina", [
    ["V04_Solarium_Piscina", "Pergola e piscina", 165, -13, 172],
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
