// Marca Natação · recolhe vídeos de natação de canais do YouTube (feeds RSS públicos, sem chave)
// e grava publico/dados/videos.json, que o ecrã "Em direto" passa em sequência.
// Uso: node videos.mjs [--saida publico/dados/videos.json]
import { readFile, writeFile } from "node:fs/promises";

const args = process.argv.slice(2);
const saida = args.includes("--saida") ? args[args.indexOf("--saida") + 1] : "publico/dados/videos.json";
const cfg = JSON.parse(await readFile(new URL("./fontes.json", import.meta.url), "utf8"));
const excluir = (cfg.excluir || []).map((p) => p.toLowerCase());
const limite = Date.now() - (cfg.maxIdadeDias || 120) * 864e5;

const ent = (s) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const tag = (xml, t) => (xml.match(new RegExp(`<${t}[^>]*>([^<]*)</${t}>`)) || [])[1] || "";

async function canal(c) {
  const url = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(c.canalId)}`;
  const r = await fetch(url, { headers: { "user-agent": "marca-natacao-videos/1.0" } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const xml = await r.text();
  const out = [];
  for (const e of xml.split("<entry>").slice(1)) {
    const id = tag(e, "yt:videoId");
    const titulo = ent(tag(e, "title"));
    const link = (e.match(/<link rel="alternate" href="([^"]+)"/) || [])[1] || "";
    const data = tag(e, "published");
    if (!/^[\w-]{11}$/.test(id)) continue;
    if (link.includes("/shorts/")) continue; // vertical, não serve para o ecrã
    if (excluir.some((p) => titulo.toLowerCase().includes(p))) continue;
    if (Date.parse(data) < limite) continue;
    out.push({ id, titulo, canal: c.nome, data });
    if (out.length >= (c.maxVideos || 10)) break;
  }
  return out;
}

const listas = [], relatorio = [];
for (const c of cfg.canais.filter((c) => c.ativa !== false)) {
  try { const v = await canal(c); listas.push(v); relatorio.push({ canal: c.nome, ok: true, videos: v.length }); }
  catch (e) { relatorio.push({ canal: c.nome, ok: false, erro: String(e.message || e) }); }
}

// intercala os canais para o ecrã não passar sempre o mesmo
const videos = [];
for (let i = 0; videos.length < (cfg.maxVideos || 40) && listas.some((l) => l[i]); i++)
  for (const l of listas) if (l[i] && videos.length < (cfg.maxVideos || 40)) videos.push(l[i]);

if (!videos.length) {
  console.error("Nenhum vídeo recolhido; mantenho o ficheiro anterior.", relatorio);
  process.exit(0);
}
await writeFile(saida, JSON.stringify({ geradoEm: new Date().toISOString(), canais: relatorio, videos }, null, 1));
console.log(`${videos.length} vídeos gravados em ${saida}`, relatorio);
