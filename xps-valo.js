/* ═══════════════════════════════════════════════════════════════════
   xps-valo.js — Valorisation au format XPS / OXPS
   ───────────────────────────────────────────────────────────────────
   Certains postes (Mac notamment) ne sortent la valorisation qu'en .xps.
   Un XPS est une archive ZIP de pages XML (FixedPage) où chaque texte est
   un élément <Glyphs UnicodeString="…" OriginX OriginY …>.

   Plutôt que d'apprendre le XPS à chaque outil, on le convertit À L'ENTRÉE
   en un vrai PDF texte (mêmes pages, textes à la même place) : le reste de
   la suite (comptage des EAN, outils, stockage Supabase, envoi automatique
   côté serveur) continue de ne voir que des PDF.

   API : window.GefecXps
     .isXps(file)          → true si .xps / .oxps
     .isValoFile(file)     → PDF ou XPS
     .toPdf(file)          → Promise<File> (PDF) — renvoie le fichier tel quel
                              s'il n'est pas XPS
   Dépendances chargées à la demande : vendor/jszip.min.js, vendor/pdf-lib.min.js
   ═══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  // Dossier de ce script : sert à retrouver vendor/ quel que soit le cadre
  const BASE = (function () {
    const s = document.currentScript && document.currentScript.src;
    return s ? s.replace(/[^/]*$/, '') : '';
  })();

  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = BASE + src;
      s.onload = res;
      s.onerror = () => rej(new Error('chargement impossible : ' + src));
      document.head.appendChild(s);
    });
  }
  async function needLibs() {
    if (!window.JSZip) await loadScript('vendor/jszip.min.js');
    if (!window.PDFLib) await loadScript('vendor/pdf-lib.min.js');
  }

  const isXps = f => !!f && (/\.o?xps$/i.test(f.name || '') ||
    /vnd\.ms-xpsdocument|oxps/i.test(f.type || ''));
  const isPdf = f => !!f && (f.type === 'application/pdf' || /\.pdf$/i.test(f.name || ''));

  // Chemin XPS (relatif ou absolu) → clé de l'archive
  function resolve(base, ref) {
    ref = decodeURIComponent(String(ref || '').trim());
    if (ref.startsWith('/')) return ref.slice(1);
    const parts = base.split('/'); parts.pop();
    for (const p of ref.split('/')) {
      if (p === '..') parts.pop(); else if (p && p !== '.') parts.push(p);
    }
    return parts.join('/');
  }
  // Recherche insensible à la casse (les noms varient selon le pilote)
  function findEntry(zip, path) {
    if (zip.files[path]) return zip.files[path];
    const low = path.toLowerCase();
    const k = Object.keys(zip.files).find(n => n.toLowerCase() === low);
    return k ? zip.files[k] : null;
  }
  const xmlOf = txt => new DOMParser().parseFromString(txt.replace(/^﻿/, ''), 'application/xml');
  const byLocal = (doc, name) => Array.from(doc.getElementsByTagName('*')).filter(e => e.localName === name);

  // Ordre des pages : .fdseq → .fdoc → PageContent ; repli sur tous les .fpage
  async function pageList(zip) {
    const pages = [];
    let seq = null;
    const rels = findEntry(zip, '_rels/.rels');
    if (rels) {
      const r = byLocal(xmlOf(await rels.async('string')), 'Relationship')
        .find(e => /fixedrepresentation/i.test(e.getAttribute('Type') || ''));
      if (r) seq = resolve('', r.getAttribute('Target'));
    }
    if (!seq) seq = Object.keys(zip.files).find(n => /\.fdseq$/i.test(n));
    const seqE = seq && findEntry(zip, seq);
    if (seqE) {
      for (const d of byLocal(xmlOf(await seqE.async('string')), 'DocumentReference')) {
        const docPath = resolve(seq, d.getAttribute('Source'));
        const docE = findEntry(zip, docPath);
        if (!docE) continue;
        for (const p of byLocal(xmlOf(await docE.async('string')), 'PageContent'))
          pages.push(resolve(docPath, p.getAttribute('Source')));
      }
    }
    if (pages.length) return pages;
    // Repli : tri naturel des .fpage trouvés
    return Object.keys(zip.files).filter(n => /\.fpage$/i.test(n))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }

  // Matrices 2D [a,b,c,d,e,f] (convention XPS / SVG)
  const ID = [1, 0, 0, 1, 0, 0];
  const mul = (m, n) => [ // applique n puis m
    m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  function parseMatrix(el) {
    let s = el.getAttribute('RenderTransform');
    if (!s) { // forme longue <X.RenderTransform><MatrixTransform Matrix="…"/>
      const child = Array.from(el.children).find(c => /\.RenderTransform$/.test(c.localName));
      const mt = child && Array.from(child.getElementsByTagName('*')).find(e => e.localName === 'MatrixTransform');
      s = mt && mt.getAttribute('Matrix');
    }
    if (!s) return null;
    const v = s.split(/[\s,]+/).map(Number);
    return v.length === 6 && v.every(isFinite) ? v : null;
  }

  // Extrait les textes d'une page : [{ str, x, y, size }] en unités XPS (1/96 po)
  function pageTexts(root) {
    const out = [];
    (function walk(el, m) {
      const t = parseMatrix(el);
      const cur = t ? mul(m, t) : m;
      if (el.localName === 'Glyphs') {
        const str = (el.getAttribute('UnicodeString') || '').replace(/^\{\}/, '');
        if (str.trim()) {
          const x = parseFloat(el.getAttribute('OriginX')) || 0;
          const y = parseFloat(el.getAttribute('OriginY')) || 0;
          const em = parseFloat(el.getAttribute('FontRenderingEmSize')) || 10;
          out.push({
            str,
            x: cur[0] * x + cur[2] * y + cur[4],
            y: cur[1] * x + cur[3] * y + cur[5],
            size: em * Math.hypot(cur[2], cur[3]),
          });
        }
      }
      for (const c of el.children) walk(c, cur);
    })(root, ID);
    return out;
  }

  async function toPdf(file) {
    if (!isXps(file)) return file;
    await needLibs();
    let zip;
    try { zip = await JSZip.loadAsync(await file.arrayBuffer()); }
    catch (e) { throw new Error('fichier XPS illisible'); }

    const { PDFDocument, StandardFonts } = PDFLib;
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const K = 72 / 96;                         // unités XPS → points PDF
    // Helvetica standard = WinAnsi : on remplace ce qu'il ne sait pas écrire
    const ok = new Map();
    const safe = s => Array.from(s.normalize('NFC')).map(ch => {
      if (!ok.has(ch)) {
        let r = ch;
        try { font.encodeText(ch); }
        catch (e) { const b = ch.normalize('NFD')[0]; r = /[ -~]/.test(b) ? b : ' '; } // é→e, sinon espace
        ok.set(ch, r);
      }
      return ok.get(ch);
    }).join('');

    const pages = await pageList(zip);
    let total = 0;
    for (const p of pages) {
      const e = findEntry(zip, p);
      if (!e) continue;
      const root = xmlOf(await e.async('string')).documentElement;
      const w = (parseFloat(root.getAttribute('Width')) || 816) * K;
      const h = (parseFloat(root.getAttribute('Height')) || 1056) * K;
      const page = pdf.addPage([w, h]);
      for (const t of pageTexts(root)) {
        const txt = safe(t.str);
        if (!txt.trim()) continue;
        page.drawText(txt, { x: t.x * K, y: h - t.y * K, size: Math.max(1, t.size * K), font });
        total++;
      }
    }
    if (!pdf.getPageCount()) throw new Error('aucune page trouvée dans le XPS');
    if (!total) throw new Error('aucun texte trouvé dans le XPS');

    const bytes = await pdf.save();
    const name = (file.name || 'valorisation.xps').replace(/\.o?xps$/i, '') + '.pdf';
    return new File([bytes], name, { type: 'application/pdf', lastModified: Date.now() });
  }

  window.GefecXps = { isXps, isPdf, isValoFile: f => isPdf(f) || isXps(f), toPdf };
})();
