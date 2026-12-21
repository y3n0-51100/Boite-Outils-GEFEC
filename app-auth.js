/* ════════════════════════════════════════════════════════════════
   GEFEC — Authentification multi-magasins + valorisations cloud (Supabase)
   Module autonome : écran de connexion, rôles, synchro de la valorisation
   par magasin, onglet Réglages admin, vue « toutes les valorisations »
   pour l'admin et les directeurs régionaux.
   ════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const cfg = window.GEFEC_CONFIG || {};
  const ROLE_LABEL = { admin: 'Administrateur', director: 'Directeur régional', store: 'Magasin', vps_director: 'Directeur VP / Soldes' };
  let sb = null;
  let CURRENT = null; // { userId, role, storeId, name }

  /* ---------- Styles ---------- */
  const css = `
  #authGate{position:fixed;inset:0;z-index:9999;background:var(--bg,#0b0e14);
    display:flex;align-items:center;justify-content:center;padding:20px;font-family:var(--font,system-ui,sans-serif)}
  #authGate.hide{display:none}
  .agate-card{width:100%;max-width:380px;background:var(--surface,#11151e);border:1px solid var(--border,#2a334a);
    border-radius:18px;box-shadow:0 24px 60px rgba(0,0,0,.5);padding:34px 30px;text-align:center;animation:agFade .4s ease both}
  @keyframes agFade{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
  .agate-logo{width:54px;height:54px;border-radius:14px;margin:0 auto 14px;display:flex;align-items:center;justify-content:center;
    font-weight:800;font-size:24px;color:#fff;background:linear-gradient(135deg,var(--primary-2,#8fb0ff),var(--primary,#5b8cff))}
  .agate-title{font-size:19px;font-weight:800;letter-spacing:-.3px;color:var(--text,#e6e9f0)}
  .agate-sub{font-size:13px;color:var(--text-3,#5c6478);margin-top:4px;margin-bottom:22px;font-weight:600}
  #authGate form{display:flex;flex-direction:column;gap:13px;text-align:left}
  #authGate label{font-size:12px;font-weight:700;color:var(--text-2,#8a93a6);display:flex;flex-direction:column;gap:5px}
  #authGate input{border:1.5px solid var(--border,#2a334a);border-radius:10px;padding:11px 13px;font-size:14px;font-family:inherit;outline:none;background:var(--surface-2,#1a2030);color:var(--text,#e6e9f0)}
  #authGate input:focus{border-color:var(--primary,#5b8cff)}
  .agate-err{font-size:12.5px;color:#f87171;font-weight:600;min-height:0;display:none}
  .agate-err.show{display:block}
  .agate-btn{margin-top:6px;background:var(--primary,#5b8cff);color:#fff;border:none;border-radius:10px;
    padding:12px;font-size:14px;font-weight:700;cursor:pointer;font-family:inherit;transition:.15s}
  .agate-btn:hover{filter:brightness(1.12)} .agate-btn:disabled{opacity:.6;cursor:wait}

  .auth-chip{display:flex;align-items:center;gap:8px;margin-left:8px}
  .ac-info{display:flex;flex-direction:column;line-height:1.15;text-align:right;margin-right:2px}
  .ac-info b{font-size:12.5px;font-weight:800;color:var(--text,#e6e9f0)}
  .ac-info span{font-size:10.5px;color:var(--text-3,#5c6478);font-weight:600}
  .auth-chip button{border:1px solid var(--border,#2a334a);background:var(--surface,#11151e);border-radius:9px;
    padding:7px 11px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;color:var(--text-2,#8a93a6);transition:.15s;white-space:nowrap}
  .auth-chip button:hover{background:var(--surface-3,#232b3d);color:var(--text,#e6e9f0)}
  .auth-chip button.primary{background:var(--primary,#5b8cff);color:#fff;border-color:transparent}

  .gmodal{position:fixed;inset:0;z-index:9998;background:rgba(3,5,10,.7);display:none;align-items:flex-start;
    justify-content:center;padding:40px 18px;overflow:auto}
  .gmodal.show{display:flex}
  .gmodal-card{width:100%;max-width:720px;background:var(--surface,#11151e);border:1px solid var(--border,#2a334a);border-radius:16px;box-shadow:0 24px 60px rgba(0,0,0,.6);
    padding:24px 26px;animation:agFade .3s ease both;color:var(--text,#e6e9f0)}
  .gmodal-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:6px}
  .gmodal-head h2{font-size:18px;font-weight:800;margin:0}
  .gmodal-close{border:none;background:var(--surface-3,#232b3d);border-radius:9px;width:32px;height:32px;cursor:pointer;font-size:16px;color:var(--text-2,#8a93a6)}
  .gmodal-sub{font-size:12.5px;color:var(--text-3,#5c6478);font-weight:600;margin-bottom:18px}
  .gform{display:grid;grid-template-columns:repeat(2,1fr);gap:12px;margin-bottom:14px}
  .gform label{font-size:11.5px;font-weight:700;color:var(--text-2,#8a93a6);display:flex;flex-direction:column;gap:4px}
  .gform input,.gform select{border:1.5px solid var(--border,#2a334a);border-radius:9px;padding:9px 11px;font-size:13px;font-family:inherit;outline:none;background:var(--surface-2,#1a2030);color:var(--text,#e6e9f0)}
  .gform input:focus,.gform select:focus{border-color:var(--primary,#5b8cff)}
  .gform .full{grid-column:1/-1}
  .gbtn{background:var(--primary,#5b8cff);color:#fff;border:none;border-radius:10px;padding:11px 16px;font-size:13.5px;font-weight:700;cursor:pointer;font-family:inherit}
  .gbtn:hover{filter:brightness(1.12)} .gbtn:disabled{opacity:.6;cursor:wait}
  .gbtn.alt{background:transparent;color:var(--primary,#5b8cff);border:1.5px solid var(--primary,#5b8cff)}
  .gbtn.danger{background:transparent;color:#f87171;border:1.5px solid rgba(248,113,113,.4)}
  .gmsg{font-size:12.5px;font-weight:600;margin:8px 0;min-height:0;color:var(--text-2,#8a93a6)}
  .gmsg.err{color:#f87171} .gmsg.ok{color:#4ade80}
  .glist{margin-top:18px;border-top:1px solid var(--border,#2a334a);padding-top:14px}
  .grow{display:flex;align-items:center;gap:10px;padding:9px 4px;border-bottom:1px solid var(--border-2,#1f2638);font-size:13px;color:var(--text,#e6e9f0)}
  .grow .gr-main{flex:1;min-width:0}
  .grow .gr-main b{font-weight:800} .grow .gr-sub{font-size:11.5px;color:var(--text-3,#5c6478);font-weight:600}
  .grow .tagrole{font-size:10.5px;font-weight:800;padding:3px 8px;border-radius:999px;background:var(--surface-3,#232b3d);color:var(--text-2,#8a93a6)}
  .grow button{border:1px solid var(--border,#2a334a);background:var(--surface,#11151e);border-radius:8px;padding:6px 10px;font-size:11.5px;font-weight:700;cursor:pointer;font-family:inherit;color:var(--text-2,#8a93a6)}
  .grow button:hover{background:var(--surface-3,#232b3d)}
  .grow button.danger{color:#f87171;border-color:rgba(248,113,113,.35)}
  .gmanage{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:14px 0}
  .gmanage input,.gmanage select{border:1px solid var(--border,#2a334a);border-radius:8px;padding:9px;background:var(--surface-2,#1a2030);color:var(--text,#e6e9f0);font:inherit;font-size:12px}
  .gmanage input{flex:1;min-width:140px}.gmanage .gbtn{padding:9px 12px;font-size:12px}
  .grow[hidden],.gempty[hidden]{display:none!important}.grow{flex-wrap:wrap}
  .grow button:disabled{opacity:.5;cursor:wait}
  #storesModal .gmodal-card,#adminModal .gmodal-card{max-width:900px}
  /* aperçu d'un masque personnalisé (au-dessus de la modale admin) */
  #maskPreview{position:fixed;inset:0;z-index:10000;background:rgba(3,5,10,.8);display:none;align-items:center;justify-content:center;padding:16px}
  #maskPreview.open{display:flex}
  #maskPreview .mp-box{background:var(--surface,#11151e);border:1px solid var(--border,#2a334a);border-radius:14px;padding:14px;max-width:min(960px,100%);max-height:100%;display:flex;flex-direction:column;gap:10px}
  #maskPreview .mp-head{display:flex;align-items:center;gap:8px;color:var(--text,#e6e9f0);font-size:14px;font-weight:800}
  #maskPreview .mp-head .mp-title{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  #maskPreview .mp-head button{border:1px solid var(--border,#2a334a);background:var(--surface,#11151e);border-radius:8px;padding:6px 10px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit;color:var(--text-2,#8a93a6)}
  #maskPreview .mp-head button.on{background:var(--surface-3,#232b3d);color:var(--text,#e6e9f0)}
  #maskPreview .mp-head button:disabled{opacity:.4;cursor:not-allowed}
  #maskPreview .mp-body{flex:1;min-height:0;overflow:auto;display:flex;align-items:center;justify-content:center}
  #maskPreview .mp-body img{max-width:100%;max-height:calc(100vh - 120px);display:block;background:#fff;border-radius:4px}
  #maskPreview .mp-body .gempty{color:var(--text-2,#8a93a6)}
  .gempty{font-size:12.5px;color:var(--text-3,#5c6478);font-weight:600;padding:10px 2px}
  .gpromo{background:var(--surface-2,#1a2030);border:1px solid var(--border,#2a334a);border-radius:12px;padding:14px 16px;margin-bottom:6px}
  .gpromo-title{font-weight:800;font-size:14px;color:var(--text,#e6e9f0)}
  .gpromo-sub{font-size:12px;color:var(--text-3,#5c6478);font-weight:600;margin:3px 0 9px}
  .gpromo-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:8px}
  .gpromo-name{font-size:12px;color:var(--text-2,#8a93a6);font-weight:600}
  .gcheck{margin:8px 0 4px;padding:10px 12px;border-radius:10px;font-size:12.5px;line-height:1.5;border:1px solid var(--border,#2a334a);background:var(--surface-2,#1a2030);color:var(--text-2,#8a93a6)}
  .gcheck.ok{border-color:transparent;background:var(--g-ok-soft,rgba(74,222,128,.12));color:var(--g-ok,#4ade80)}
  .gcheck.warn{border-color:transparent;background:var(--g-warn-soft,rgba(251,191,36,.12));color:var(--g-warn,#fbbf24)}
  .gcheck.error{border-color:transparent;background:var(--g-bad-soft,rgba(248,113,113,.12));color:var(--g-bad,#f87171)}
  .gcheck .gc-head{font-weight:700;margin:2px 0}
  .gcheck ul{margin:4px 0 4px 18px;color:var(--text-2,#8a93a6)}
  .gcheck li.error{color:var(--g-bad,#f87171)} .gcheck li.warn{color:var(--g-warn,#fbbf24)}
  .gcheck details{margin-top:4px;color:var(--text-2,#8a93a6)} .gcheck summary{cursor:pointer;font-weight:700}
  .gcheck .gc-foot{margin-top:6px;font-weight:600;color:var(--text,#e6e9f0)}
  .gsep{border:none;border-top:1px solid var(--border,#2a334a);margin:16px 0}
  .stsum{display:flex;gap:9px;flex-wrap:wrap;margin-bottom:14px}
  .stsum .pill{padding:7px 13px;border-radius:10px;background:var(--surface-2,#1a2030);font-size:12.5px;font-weight:700;color:var(--text-2,#8a93a6)}
  .stsum .pill b{font-size:15px;margin-left:3px}
  .stsum .pill.ok b{color:#4ade80}
  .stsum .pill.late b{color:#fbbf24}
  .stsum .pill.never b{color:#f87171}
  .stbadge{font-size:10px;font-weight:800;padding:3px 8px;border-radius:999px;white-space:nowrap;flex-shrink:0}
  .stbadge.ok{background:rgba(74,222,128,.14);color:#4ade80}
  .stbadge.late{background:rgba(251,191,36,.14);color:#fbbf24}
  .stbadge.never{background:rgba(248,113,113,.14);color:#f87171}
  /* prep-status supprimé — intégré dans .status-ribbon (index.html) */
  .promo-body{font-size:13.5px;color:var(--text-2,#8a93a6)}
  .promo-ok{font-size:15px;font-weight:800;color:#4ade80;margin-bottom:10px}
  .promo-warn{font-size:15px;font-weight:800;color:#fbbf24;margin-bottom:10px}
  .promo-info{margin:4px 0}
  .promo-info b{color:var(--text,#e6e9f0)}
  .promo-age{color:var(--text-3,#5c6478);font-weight:600}
  .promo-note{margin-top:12px;padding:11px 13px;background:var(--surface-2,#1a2030);border-radius:10px;font-size:12.5px;line-height:1.5}
  .help-row{display:flex;gap:14px;align-items:flex-start;padding:14px 0;border-top:1px solid var(--border,#1f2638)}
  .help-row:first-child{border-top:none}
  .help-ic{font-size:24px;flex-shrink:0;line-height:1}
  .help-row b{font-size:14px;color:var(--text,#e6e9f0)}
  .help-sub{font-size:12.5px;color:var(--text-2,#8a93a6);margin:3px 0 9px;line-height:1.45}
  .help-link{display:inline-block;text-decoration:none;font-size:12.5px;padding:8px 14px}
  @media(max-width:560px){.gform{grid-template-columns:1fr}}
  .gmask-name{display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:700;color:var(--text-2,#8a93a6);margin:8px 0}
  .gmask-name input{padding:9px 11px;border:1px solid var(--border,#2a334a);border-radius:9px;font-size:14px;font-weight:600;text-transform:uppercase;background:var(--surface-2,#1a2030);color:var(--text,#e6e9f0)}
  .gate-input{width:100%;box-sizing:border-box;border:1.5px solid var(--border,#2a334a);border-radius:10px;
    padding:11px 13px;font-size:14px;font-family:inherit;outline:none;
    background:var(--surface-2,#1a2030);color:var(--text,#e6e9f0)}
  .gate-input:focus{border-color:var(--primary,#5b8cff)}
  .gate-fmt{display:flex;gap:18px;align-items:center;margin-bottom:12px;font-size:13px;color:var(--text-2,#8a93a6);font-weight:600}
  .gate-fmt b{color:var(--text,#e6e9f0);font-weight:700;min-width:74px}
  .gate-fmt label{display:flex;align-items:center;gap:6px;cursor:pointer;color:var(--text,#e6e9f0)}
  .gate-lbl{display:block;font-size:12px;font-weight:700;color:var(--text-2,#8a93a6);margin-bottom:6px}
  .gmask-name textarea{padding:10px 12px;border:1px solid var(--border,#2a334a);border-radius:9px;font-size:13px;
    font-family:inherit;line-height:1.55;background:var(--surface-2,#1a2030);color:var(--text,#e6e9f0);resize:vertical;outline:none}
  .gmask-name textarea:focus{border-color:var(--primary,#5b8cff)}

  /* Générateur d'affiches : l'outil Étiquettes chargé hors écran, sans
     interface (contrôle de lecture des plans avant publication). */
  #gefecExportFrame{position:fixed;left:-20000px;top:0;width:1200px;height:1600px;border:0;z-index:-1}

  /* Création de compte (écran de connexion) */
  #authGate{overflow:auto}
  #authGate form[hidden]{display:none}
  .agate-card{margin:auto}
  .agate-link{background:none;border:none;color:var(--text-2,#8a93a6);font-size:12.5px;font-weight:600;cursor:pointer;font-family:inherit;padding:6px;margin-top:2px}
  .agate-link b{color:var(--primary,#5b8cff)}
  .agate-group{font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.5px;color:var(--text-3,#5c6478);margin-top:6px;border-top:1px solid var(--border,#2a334a);padding-top:12px}
  .agate-drop{border:2px dashed var(--border,#2a334a);border-radius:12px;padding:16px;text-align:center;cursor:pointer;background:var(--surface-2,#1a2030);display:flex;flex-direction:column;gap:4px;font-size:13px;font-weight:700;color:var(--text,#e6e9f0);outline:none}
  .agate-drop small{font-size:11.5px;font-weight:600;color:var(--text-3,#5c6478)}
  .agate-drop:hover,.agate-drop:focus,.agate-drop.over{border-color:var(--primary,#5b8cff)}
  .agate-drop.loaded{border-style:solid;border-color:#4ade80}
  .agate-dl{font-size:12.5px;font-weight:700;color:var(--primary,#5b8cff);text-decoration:none;text-align:center}
  .agate-dl:hover{text-decoration:underline}

  /* Espace magasin : seul écran d'un compte magasin, par-dessus la coque */
  #storePortal{position:fixed;inset:0;z-index:9990;background:var(--bg,#0b0e14);display:none;overflow:auto;
    padding:28px 16px;font-family:var(--font,system-ui,sans-serif);color:var(--text,#e6e9f0)}
  #storePortal.show{display:block}
  body.is-portal .shell{display:none}
  .sp-wrap{max-width:760px;margin:0 auto;display:flex;flex-direction:column;gap:18px}
  .sp-head{display:flex;align-items:center;gap:14px}
  .sp-title{flex:1;min-width:0;display:flex;flex-direction:column}
  .sp-title b{font-size:18px;font-weight:800}
  .sp-title span{font-size:12px;color:var(--text-3,#5c6478);font-weight:600}
  #storePortal .sp-card{max-width:none;width:100%;box-sizing:border-box}
  .sp-actions{margin-top:16px}
  .sp-camp{display:inline-flex;align-items:center;gap:8px;text-decoration:none}
  .sp-drop{margin-top:16px}
  .sp-drop[hidden],.sp-valo_replace[hidden]{display:none}
  .sp-valo_replace{margin-top:14px}
  .sp-valo{display:flex;align-items:center;gap:12px;margin-top:10px;font-size:14px;font-weight:600;line-height:1.4}
  .sp-valo_dot{flex-shrink:0;width:34px;height:34px;border-radius:50%;display:grid;place-items:center;font-size:17px}
  .sp-valo.is-ok .sp-valo_dot{background:rgba(74,222,128,.16)}
  .sp-valo.is-late .sp-valo_dot{background:rgba(248,113,113,.18)}
  .sp-valo.is-late b.sp-valo_state{color:#f87171}
  .sp-valo.is-ok b.sp-valo_state{color:#4ade80}
  .sp-banner{display:flex;align-items:center;gap:14px;padding:18px 22px;border-radius:16px;
    background:linear-gradient(135deg,#fbbf24,#f59e0b);color:#1a1205;box-shadow:0 10px 30px rgba(251,191,36,.25)}
  .sp-banner_icon{font-size:28px;line-height:1;flex-shrink:0}
  .sp-banner_text{font-size:17px;font-weight:800;letter-spacing:-.2px;line-height:1.35}
  .sp-dl{display:inline-block;margin-top:10px}
  @media(max-width:560px){.sp-head{flex-wrap:wrap}.vgate-card{padding:24px 18px}}
  .vgate-card{width:100%;max-width:560px;background:var(--surface,#11151e);border:1px solid var(--border,#2a334a);
    border-radius:18px;box-shadow:0 24px 60px rgba(0,0,0,.5);padding:34px 32px;animation:agFade .4s ease both;color:var(--text,#e6e9f0)}
  .vgate-badge{display:inline-block;font-size:11px;font-weight:800;letter-spacing:.4px;text-transform:uppercase;
    padding:5px 11px;border-radius:999px;background:rgba(251,191,36,.14);color:#fbbf24;margin-bottom:14px}
  .vgate-title{font-size:21px;font-weight:800;letter-spacing:-.3px;margin-bottom:8px}
  .vgate-sub{font-size:13.5px;line-height:1.55;color:var(--text-2,#8a93a6);font-weight:600}
  .vgate-sub b{color:var(--text,#e6e9f0)}
  .vgate-drop{margin-top:20px;border:2px dashed var(--border,#2a334a);border-radius:14px;padding:26px 20px;text-align:center;
    cursor:pointer;transition:.15s;background:var(--surface-2,#1a2030)}
  .vgate-drop:hover,.vgate-drop.over{border-color:var(--primary,#5b8cff);background:var(--surface-3,#232b3d)}
  .vgate-drop .ic{font-size:30px;line-height:1;margin-bottom:8px}
  .vgate-drop .t{font-size:14.5px;font-weight:800}
  .vgate-drop .d{font-size:12px;color:var(--text-3,#5c6478);font-weight:600;margin-top:4px}
  .vgate-msg{font-size:13px;font-weight:700;margin-top:14px;min-height:18px}
  .vgate-msg.err{color:#f87171} .vgate-msg.ok{color:#4ade80} .vgate-msg.wait{color:var(--text-2,#8a93a6)}
  .vgate-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:20px;
    border-top:1px solid var(--border,#2a334a);padding-top:16px}
  .vgate-help{font-size:12px;color:var(--text-3,#5c6478);font-weight:600}
  `;

  /* ---------- petits utilitaires ---------- */
  const el = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function toast(msg, err) { if (window.showToast) window.showToast(msg, !!err); }

  /* ---------- DOM : écran de connexion + chip + modales ---------- */
  function buildDom() {
    const style = document.createElement('style'); style.textContent = css; document.head.appendChild(style);

    let gate = el('authGate');
    if (!gate) { gate = document.createElement('div'); gate.id = 'authGate'; document.body.appendChild(gate); }
    gate.innerHTML = `
      <div class="agate-card">
        <div class="agate-logo">G</div>
        <div class="agate-title">Boîte à Outils GEFEC</div>
        <div class="agate-sub" id="agSubTitle">Connexion</div>
        <form id="agForm">
          <label>Nom du magasin<input id="agUser" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
          <label>Mot de passe<input id="agPass" type="password" autocomplete="current-password" required></label>
          <div class="agate-err" id="agErr"></div>
          <button class="agate-btn" type="submit" id="agSubmit">Se connecter</button>
          <button class="agate-link" type="button" id="agToSignup">Pas encore de compte ? <b>Créer un compte</b></button>
        </form>
        <form id="suForm" hidden novalidate>
          <label>Nom du magasin<input id="suName" autocomplete="organization" placeholder="ex : BUT Reims" required></label>
          <label>Mot de passe<input id="suPass" type="password" autocomplete="new-password" placeholder="8 caractères minimum" required></label>
          <label>Confirmer le mot de passe<input id="suPass2" type="password" autocomplete="new-password" required></label>
          <div class="agate-group">Valorisation du stock</div>
          <div class="agate-drop" id="suDrop" tabindex="0" role="button">
            <span id="suDropT">Déposez votre valorisation (PDF ou XPS)</span>
            <small>ou cliquez pour la choisir · .pdf ou .xps</small>
            <input type="file" id="suFile" accept="application/pdf,.pdf,.xps,.oxps" hidden>
          </div>
          <a class="agate-dl" href="docs/Comment-ajouter-sa-valorisation.pdf" download>⬇️ Comment ajouter sa valorisation (PDF)</a>
          <div class="agate-err" id="suErr"></div>
          <button class="agate-btn" type="submit" id="suSubmit">Créer mon compte</button>
          <button class="agate-link" type="button" id="suToLogin">Déjà un compte ? <b>Se connecter</b></button>
        </form>
      </div>`;
    el('agForm').addEventListener('submit', onLoginSubmit);
    el('suForm').addEventListener('submit', onSignupSubmit);
    el('agToSignup').addEventListener('click', () => showSignup(true));
    el('suToLogin').addEventListener('click', () => showSignup(false));
    const suDrop = el('suDrop');
    suDrop.addEventListener('click', () => el('suFile').click());
    suDrop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el('suFile').click(); } });
    el('suFile').addEventListener('change', e => { if (e.target.files[0]) suPick(e.target.files[0]); });
    suDrop.addEventListener('dragover', e => { e.preventDefault(); suDrop.classList.add('over'); });
    suDrop.addEventListener('dragleave', () => suDrop.classList.remove('over'));
    suDrop.addEventListener('drop', e => {
      e.preventDefault(); suDrop.classList.remove('over');
      if (e.dataTransfer.files.length) suPick(e.dataTransfer.files[0]);
    });

    // chip dans l'en-tête
    const right = document.querySelector('.hero-right') || document.querySelector('header');
    if (right) {
      const chip = document.createElement('div');
      chip.className = 'auth-chip'; chip.id = 'authChip'; chip.hidden = true;
      chip.innerHTML = `
        <span class="ac-info"><b id="acName"></b><span id="acRole"></span></span>
        <button id="acStores" hidden>📂 Valorisations</button>
        <button id="acHelp" title="Aide et support">❔ Aide</button>
        <button id="acLogout">Déconnexion</button>`;
      right.appendChild(chip);
      el('acLogout').addEventListener('click', doLogout);
      el('acStores').addEventListener('click', openStores);
      el('acHelp').addEventListener('click', openHelp);
    }

    // modale admin
    const admin = document.createElement('div'); admin.className = 'gmodal'; admin.id = 'adminModal';
    admin.innerHTML = `
      <div class="gmodal-card">
        <div class="gmodal-head"><h2 id="admTitle">⚙️ Réglages</h2><button class="gmodal-close" data-close>✕</button></div>

        <div data-adm="masks">
        <div class="gpromo-sub" style="margin-top:0">Masques personnalisés (Étiquettes) — opérations spéciales (SOLDES, VENTES PRIVÉES…), disponibles chez tous les magasins. Déposez le PDF A4 du masque (obligatoire) : sa première page devient le fond. Vous pouvez aussi déposer un PDF A5 (optionnel — planche A4 paysage avec les 2 étiquettes A5 côte à côte) pour activer le format A5 pour ce masque ; sans lui, le choix A5 reste grisé dans l'outil. Le contenu produit se cale automatiquement comme « PROMO DU MOMENT ».</div>
        <div class="gpromo">
          <div class="glist" id="masksList"><div class="gempty">Chargement…</div></div>
          <div class="gpromo-title" style="margin-top:12px">Ajouter un masque</div>
          <label class="gmask-name">Nom affiché<input id="maskName" autocapitalize="characters" placeholder="ex : SOLDES"></label>
          <div class="gpromo-actions">
            <button class="gbtn alt" id="maskPickPdf">Choisir le PDF A4…</button>
            <span class="gpromo-name" id="maskNamePdf"></span>
          </div>
          <input type="file" id="maskFilePdf" accept="application/pdf,.pdf" style="display:none">
          <div class="gpromo-actions">
            <button class="gbtn alt" id="maskPickPdfA5">Choisir le PDF A5 (optionnel)…</button>
            <span class="gpromo-name" id="maskNamePdfA5"></span>
          </div>
          <input type="file" id="maskFilePdfA5" accept="application/pdf,.pdf" style="display:none">
          <div class="gpromo-actions"><button class="gbtn" id="maskAdd">＋ Publier le masque</button></div>
          <div class="gmsg" id="maskMsg"></div>
        </div>

        </div>

        <div data-adm="base">
        <div class="gpromo-sub" style="margin-top:0">La base article NOSICA (éco-participations, libellés, prix de vente) se met à jour automatiquement chaque nuit. Ce bouton relance la même mise à jour tout de suite : téléchargement de la base, conversion, publication. Comptez 1 à 3 minutes, puis rechargez la page.</div>
        <div class="gpromo">
          <div class="gpromo-title">Base en ligne (base Excel + produits JSON, mise à jour de nuit)</div>
          <div class="gmsg" id="baseCurrent"></div>
          <div class="gpromo-title" style="margin-top:12px">Dernière mise à jour lancée</div>
          <div class="gmsg" id="baseRun">Chargement…</div>
          <div class="gpromo-actions">
            <button class="gbtn" id="baseUpdate" type="button">🔄 Mise à jour de la base NOSICA</button>
            <a class="gbtn alt help-link" id="baseRunLink" href="#" target="_blank" rel="noopener" hidden>Voir le détail sur GitHub</a>
          </div>
          <div class="gmsg" id="baseMsg"></div>
        </div>
        </div>

        <div data-adm="comptes">
        <div class="gmodal-sub">Gérez les accès magasins et directeurs. Supprimer un compte ne supprime pas sa valorisation. Les administrateurs sont protégés.</div>
        <div class="gform">
          <label>Identifiant<input id="naUser" autocapitalize="none" spellcheck="false" placeholder="ex : reims"></label>
          <label>Mot de passe<input id="naPass" placeholder="mot de passe"></label>
          <label>Rôle<select id="naRole">
            <option value="store">Magasin</option>
            <option value="director">Directeur régional</option>
            <option value="admin">Administrateur</option>
          </select></label>
          <label>Nom affiché<input id="naName" placeholder="ex : BUT Reims"></label>
          <label class="naStoreField">Code magasin<input id="naStoreId" placeholder="ex : 51100"></label>
          <label class="naStoreField">Région<input id="naRegion" placeholder="ex : Grand Est"></label>
        </div>
        <button class="gbtn" id="naCreate">＋ Créer le compte</button>
        <div class="gmsg" id="naMsg"></div>
        <div class="gmanage"><input id="naSearch" type="search" aria-label="Rechercher" placeholder="Nom, identifiant, code…"><select id="naFilter" aria-label="Filtrer"><option value="">Tous les rôles</option><option value="store">Magasins</option><option value="director">Directeurs régionaux</option><option value="vps_director">VP/Soldes</option><option value="admin">Administrateurs</option></select><button class="gbtn alt" id="naRefresh" type="button">Actualiser</button></div><div class="gmsg" id="naCount" aria-live="polite"></div><div class="glist" id="naList"><div class="gempty">Chargement…</div></div>
        </div>
      </div>`;
    document.body.appendChild(admin);
    admin.querySelector('[data-close]').addEventListener('click', () => admin.classList.remove('show'));
    admin.addEventListener('click', e => { if (e.target === admin) admin.classList.remove('show'); });
    el('naRole').addEventListener('change', syncStoreFields);
    el('naCreate').addEventListener('click', onCreateAccount);
    el('naSearch').addEventListener('input', () => filterManagement('na'));
    el('naFilter').addEventListener('change', () => filterManagement('na'));
    el('naRefresh').addEventListener('click', refreshAccounts);
    // masques personnalisés (admin)
    el('maskPickPdf').addEventListener('click', () => el('maskFilePdf').click());
    el('maskFilePdf').addEventListener('change', () => { const f = el('maskFilePdf').files[0]; el('maskNamePdf').textContent = f ? f.name : ''; });
    el('maskPickPdfA5').addEventListener('click', () => el('maskFilePdfA5').click());
    el('maskFilePdfA5').addEventListener('change', () => { const f = el('maskFilePdfA5').files[0]; el('maskNamePdfA5').textContent = f ? f.name : ''; });
    el('maskAdd').addEventListener('click', onAddMask);


    // mise à jour manuelle de la base NOSICA
    el('baseUpdate').addEventListener('click', onBaseUpdate);

    // modale valorisations (admin + directeurs)
    const stores = document.createElement('div'); stores.className = 'gmodal'; stores.id = 'storesModal';
    stores.innerHTML = `
      <div class="gmodal-card">
        <div class="gmodal-head"><h2>📂 Valorisations des magasins</h2><button class="gmodal-close" data-close>✕</button></div>
        <div class="gmodal-sub">Consultez et chargez la valorisation de n'importe quel magasin.</div>
        <div class="gmanage"><input id="stSearch" type="search" aria-label="Rechercher" placeholder="Nom, identifiant, code…"><select id="stFilter" aria-label="Filtrer"><option value="">Tous les magasins</option><option value="ok">À jour</option><option value="late">En retard</option><option value="never">Sans valorisation</option><option value="incomplete">À nettoyer</option><option value="orphan">Sans compte</option></select><button class="gbtn alt" id="stRefresh" type="button">Actualiser</button></div><div class="gmsg" id="stCount" aria-live="polite"></div><div id="stMsg" class="gmsg" aria-live="polite"></div><div class="glist" id="stList"><div class="gempty">Chargement…</div></div>
      </div>`;
    document.body.appendChild(stores);
    el('stSearch').addEventListener('input', () => filterManagement('st'));
    el('stFilter').addEventListener('change', () => filterManagement('st'));
    el('stRefresh').addEventListener('click', openStores);
    stores.querySelector('[data-close]').addEventListener('click', () => stores.classList.remove('show'));
    stores.addEventListener('click', e => { if (e.target === stores) stores.classList.remove('show'); });

    // pop-up générique affiché à l'ouverture d'un outil (plan promo / affiches / médias)
    const mod = document.createElement('div'); mod.className = 'gmodal'; mod.id = 'modModal';
    mod.innerHTML = `
      <div class="gmodal-card" style="max-width:480px">
        <div class="gmodal-head"><h2 id="modTitle"></h2></div>
        <div id="modBody" class="promo-body"><div class="gempty">Chargement…</div></div>
        <div style="text-align:right;margin-top:18px"><button class="gbtn" id="modOk">Compris</button></div>
      </div>`;
    document.body.appendChild(mod);
    mod.addEventListener('click', e => { if (e.target === mod) mod.classList.remove('show'); });
    el('modOk').addEventListener('click', () => {
      mod.classList.remove('show');
      const a = modOkAction; modOkAction = null;
      if (a) a();
    });

    // modale Aide & support
    const help = document.createElement('div'); help.className = 'gmodal'; help.id = 'helpModal';
    help.innerHTML = `
      <div class="gmodal-card" style="max-width:500px">
        <div class="gmodal-head"><h2>❔ Aide & support</h2><button class="gmodal-close" data-close>✕</button></div>
        <div class="promo-body">
          <div class="help-row">
            <div class="help-ic">📘</div>
            <div><b>Guide d'utilisation</b><div class="help-sub">Tout l'outil en 2 pages (connexion, croisement, impression…).</div>
              <a class="gbtn alt help-link" href="docs/Guide-Outil-Promo-GEFEC.pdf" target="_blank" rel="noopener">Ouvrir le guide PDF</a></div>
          </div>
          <div class="help-row">
            <div class="help-ic">🛟</div>
            <div><b>Un souci, un bug, une question ?</b><div class="help-sub">Rémi SCHAFFHAUSER vous répond. Le message est pré-rempli avec les infos techniques utiles au diagnostic.</div>
              <button class="gbtn help-link" id="helpReport">✉️ Signaler un problème</button></div>
          </div>
        </div>
      </div>`;
    document.body.appendChild(help);
    help.querySelector('[data-close]').addEventListener('click', () => help.classList.remove('show'));
    help.addEventListener('click', e => { if (e.target === help) help.classList.remove('show'); });
    el('helpReport').addEventListener('click', reportProblem);

    // Espace magasin : l'unique écran d'un compte magasin. Pas d'outil : sa
    // valorisation, et le lien vers le site « Campagnes » où il imprime ses
    // affiches PEM, TV, Star, CETELEM et 1er Prix.
    const sp = document.createElement('div'); sp.id = 'storePortal';
    sp.innerHTML = `
      <div class="sp-wrap">
        <div class="sp-head">
          <div class="agate-logo" style="margin:0">G</div>
          <div class="sp-title"><b id="spName"></b><span>Espace magasin · Boîte à Outils GEFEC</span></div>
          <button class="gbtn alt" id="spLogout" type="button">Déconnexion</button>
        </div>

        <div class="sp-banner" role="note">
          <span class="sp-banner_icon" aria-hidden="true">📦</span>
          <span class="sp-banner_text">Si je mets un produit à l'expo, je mets à jour ma valo :)</span>
        </div>

        <section class="vgate-card sp-card">
          <div class="vgate-title">Imprimer mes affiches</div>
          <div class="vgate-sub">PEM, TV, Produits Star, CETELEM et 1er Prix : choisissez la campagne, le format (A4 / A5) et la période, puis imprimez. Seuls les produits de votre valorisation sont imprimés. Connectez-vous avec le même identifiant et le même mot de passe.</div>
          <div class="sp-actions"><a class="gbtn sp-camp" href="campagnes/">🖨 Ouvrir le site Campagnes</a></div>
        </section>

        <section class="vgate-card sp-card">
          <div class="vgate-title">Ma valorisation</div>
          <div class="sp-valo" id="spValoInfo">Chargement…</div>
          <button class="gbtn alt sp-valo_replace" id="spValoReplace" type="button" hidden>Remplacer ma valorisation</button>
          <div class="agate-drop sp-drop" id="spDrop" tabindex="0" role="button" hidden>
            <span>Déposez votre nouvelle valorisation (PDF ou XPS)</span>
            <small>ou cliquez pour la choisir · .pdf ou .xps</small>
            <input type="file" id="spFile" accept="application/pdf,.pdf,.xps,.oxps" hidden>
          </div>
          <a class="agate-dl sp-dl" href="docs/Comment-ajouter-sa-valorisation.pdf" download>⬇️ Comment ajouter sa valorisation (PDF)</a>
          <div class="vgate-msg" id="spValoMsg"></div>
        </section>
      </div>`;
    document.body.appendChild(sp);
    el('spLogout').addEventListener('click', doLogout);
    el('spValoReplace').addEventListener('click', () => { el('spDrop').hidden = false; el('spValoReplace').hidden = true; el('spFile').click(); });
    const spDrop = el('spDrop');
    spDrop.addEventListener('click', () => el('spFile').click());
    spDrop.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el('spFile').click(); } });
    el('spFile').addEventListener('change', e => { if (e.target.files[0]) onPortalValo(e.target.files[0]); e.target.value = ''; });
    spDrop.addEventListener('dragover', e => { e.preventDefault(); spDrop.classList.add('over'); });
    spDrop.addEventListener('dragleave', () => spDrop.classList.remove('over'));
    spDrop.addEventListener('drop', e => {
      e.preventDefault(); spDrop.classList.remove('over');
      if (e.dataTransfer.files.length) onPortalValo(e.dataTransfer.files[0]);
    });
  }

  function syncStoreFields() {
    const isStore = el('naRole').value === 'store';
    document.querySelectorAll('.naStoreField').forEach(f => f.style.display = isStore ? '' : 'none');
  }

  /* ---------- Connexion ----------
     L'identifiant est le nom du magasin, normalisé de la même façon qu'à la
     création du compte (fonction « store-signup ») : « BUT Reims » -> but-reims. */
  function loginSlug(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }
  async function onLoginSubmit(e) {
    e.preventDefault();
    const err = el('agErr'), btn = el('agSubmit');
    err.classList.remove('show'); btn.disabled = true; btn.textContent = 'Connexion…';
    const raw = (el('agUser').value || '').trim().toLowerCase();
    const pass = el('agPass').value || '';
    const email = raw.includes('@') ? raw : `${loginSlug(raw)}@${cfg.EMAIL_DOMAIN || 'gefec.local'}`;
    try {
      const { error } = await sb.auth.signInWithPassword({ email, password: pass });
      if (error) throw error;
      await onAuthed();
    } catch (ex) {
      err.textContent = 'Nom du magasin ou mot de passe incorrect.';
      err.classList.add('show');
    } finally {
      btn.disabled = false; btn.textContent = 'Se connecter';
    }
  }

  async function doLogout() {
    try { localStorage.removeItem('gefec-accueil'); } catch (e) {}
    try { await sb.auth.signOut(); } catch (e) {}
    location.reload();
  }

  /* ---------- Après authentification ---------- */
  async function onAuthed() {
    const { data: { user } } = await sb.auth.getUser();
    if (!user) { showGate(); return; }
    // profil (rôle + magasin)
    let prof = null;
    try {
      const { data } = await sb.from('profiles').select('role, store_id, display_name').eq('user_id', user.id).single();
      prof = data;
    } catch (e) {}
    if (!prof) {
      el('agErr').textContent = "Compte sans profil — contactez l'administrateur.";
      el('agErr').classList.add('show');
      await sb.auth.signOut(); showGate(); return;
    }
    // compte du site directeurs « Ventes privées & Soldes » : aucun accès ici
    if (prof.role === 'vps_director') {
      el('agErr').textContent = "Ce compte sert uniquement au site Ventes privées & Soldes (vp-soldes-but.pages.dev).";
      el('agErr').classList.add('show');
      await sb.auth.signOut(); showGate(); return;
    }
    CURRENT = { userId: user.id, role: prof.role, storeId: prof.store_id, name: prof.display_name || user.email };
    window.GEFEC_ROLE = prof.role;   // lu par les outils (réglages réservés à l'administrateur)
    if (prof.role !== 'store') { try { localStorage.removeItem('gefec-accueil'); } catch (e) {} }

    // horodatage de connexion (tableau de bord) — sans bloquer si la migration SQL n'est pas faite
    try { sb.rpc('mark_seen'); } catch (e) {}

    // Magasin : aucun accès à l'outil. Aucune coque, aucun cadre d'outil
    // chargé — uniquement son espace (historique, adresses, réception).
    if (CURRENT.role === 'store') {
      if (!CURRENT.storeId) {
        el('agErr').textContent = "Compte magasin incomplet — contactez l'administrateur.";
        el('agErr').classList.add('show');
        await sb.auth.signOut(); showGate(); return;
      }
      // directement sur le site Campagnes : même session (même clé de
      // stockage Supabase), donc ni identifiant ni mot de passe à ressaisir.
      // Mémorisé : aux visites suivantes, l'accueil du site renvoie vers
      // Campagnes avant même de charger la Boîte à Outils (index.html).
      try { localStorage.setItem('gefec-accueil', 'campagnes'); } catch (e) {}
      location.replace('campagnes/');
      return;
    }

    // en-tête
    el('authChip').hidden = false;
    el('acName').textContent = CURRENT.name;
    el('acRole').textContent = ROLE_LABEL[CURRENT.role] || CURRENT.role;
    el('acStores').hidden = !(CURRENT.role === 'admin' || CURRENT.role === 'director');

    // profil d'accès : la coque n'ouvre aucun outil avant de savoir QUI se connecte
    if (window.applyUserMode) window.applyUserMode({
      role: CURRENT.role, storeId: CURRENT.storeId, name: CURRENT.name,
    });

    hideGate();

    // tout le monde : charger les documents partagés publiés par l'admin
    await loadAllSharedDocs();
    // masques personnalisés (SOLDES, etc.) → injectés dans Étiquettes
    await loadCustomMasks();
    // panneau "état de préparation" sur l'accueil
    renderHomeStatus();
    // administrateur : sa propre valorisation, mémorisée, est rechargée seule ;
    // la console admin (admin-console.js) peut alors charger ses données
    if (CURRENT.role === 'admin') {
      await loadMyValo();
      document.dispatchEvent(new CustomEvent('gefec:admin-ready'));
    }
  }

  /* ---------- Valorisation de l'administrateur ----------
     L'administrateur est directeur d'un magasin (profil.store_id, ex.
     Conflans) : sa valorisation EST celle de ce magasin — même dépôt que
     les magasins (bucket « valorisations », table valorisations), donc un
     seul fichier sert ses outils ET le site « Campagnes » de son magasin.
     Sans magasin rattaché : mémorisée dans le bucket « shared », sous
     admin/<id utilisateur>/. Rechargée à chaque connexion. */
  const myValoPath = () => `admin/${CURRENT.userId}/valorisation.pdf`;
  const myValoMetaPath = () => `admin/${CURRENT.userId}/valorisation.json`;
  let MY_VALO = null;            // { name, ean_count, updated_at, store_id? }
  async function loadMyValo() {
    if (CURRENT.storeId) {
      try {
        const { data } = await sb.from('valorisations').select('file_name, ean_count, updated_at')
          .eq('store_id', CURRENT.storeId).maybeSingle();
        MY_VALO = data ? { name: data.file_name, ean_count: data.ean_count, updated_at: data.updated_at, store_id: CURRENT.storeId } : null;
      } catch (e) { MY_VALO = null; }
      if (MY_VALO) await loadStoreValo(CURRENT.storeId, true);
      return;
    }
    try {
      const { data: meta } = await sb.storage.from('shared').download(myValoMetaPath());
      MY_VALO = meta ? JSON.parse(await meta.text()) : null;
    } catch (e) { MY_VALO = null; }
    if (!MY_VALO) return;
    try {
      const { data, error } = await sb.storage.from('shared').download(myValoPath());
      if (error || !data) return;
      const file = new File([data], MY_VALO.name || 'valorisation.pdf', { type: 'application/pdf' });
      if (window.setValoFile) await window.setValoFile(file, { fromCloud: true });
    } catch (e) {}
  }
  async function saveMyValo(file, eanCount) {
    if (CURRENT.storeId) {
      const { error } = await sb.storage.from('valorisations')
        .upload(valoPath(CURRENT.storeId), file, { upsert: true, contentType: 'application/pdf' });
      if (error) throw error;
      const now = new Date().toISOString();
      const { error: merr } = await sb.from('valorisations').upsert({
        store_id: CURRENT.storeId, file_path: valoPath(CURRENT.storeId),
        file_name: file.name, ean_count: eanCount, updated_at: now, updated_by: CURRENT.userId,
      });
      if (merr) throw merr;
      MY_VALO = { name: file.name, ean_count: eanCount, updated_at: now, store_id: CURRENT.storeId };
      document.dispatchEvent(new CustomEvent('gefec:my-valo', { detail: MY_VALO }));
      return;
    }
    const { error } = await sb.storage.from('shared')
      .upload(myValoPath(), file, { upsert: true, contentType: 'application/pdf', cacheControl: '0' });
    if (error) throw error;
    MY_VALO = { name: file.name, ean_count: eanCount, updated_at: new Date().toISOString() };
    await sb.storage.from('shared').upload(myValoMetaPath(),
      new Blob([JSON.stringify(MY_VALO)], { type: 'application/json' }), { upsert: true, contentType: 'application/json', cacheControl: '0' });
    document.dispatchEvent(new CustomEvent('gefec:my-valo', { detail: MY_VALO }));
  }

  /* ---------- Espace magasin ----------
     Un compte magasin ne voit jamais la coque : ni outil, ni dépôt d'autre
     chose que sa valorisation. Il imprime ses affiches sur le site
     « Campagnes » (dossier campagnes/), avec le même identifiant. */
  let STORE_ROW = null;
  const isStoreUser = () => !!(CURRENT && CURRENT.role === 'store' && CURRENT.storeId);

  async function loadStoreRow() {
    try {
      const { data } = await sb.from('stores').select('id, name').eq('id', CURRENT.storeId).maybeSingle();
      STORE_ROW = data || null;
    } catch (e) { STORE_ROW = null; }
    return STORE_ROW;
  }

  async function openStorePortal() {
    document.body.classList.add('is-portal');
    el('storePortal').classList.add('show');
    el('spName').textContent = (STORE_ROW && STORE_ROW.name) || CURRENT.name;
    await renderPortalValo();
  }

  /* Valorisation : le magasin la met à jour lui-même. Au-delà de 20 jours,
     le site « Campagnes » ne lui donne plus accès à ses campagnes. */
  function spValoMsg(text, cls) {
    const m = el('spValoMsg'); if (m) { m.className = 'vgate-msg ' + (cls || ''); m.textContent = text; }
  }
  /* Statut en un coup d'œil. La zone de dépôt ne s'affiche que s'il faut
     déposer (aucune valorisation, ou trop ancienne pour imprimer ses
     campagnes) ; sinon un bouton « Remplacer » suffit. */
  const VALO_SEND_DAYS = 20;        // au-delà, le site « Campagnes » est verrouillé
  async function renderPortalValo() {
    const info = el('spValoInfo');
    const upd = await getValoUpdatedAt(CURRENT.storeId);
    const none = !upd || isNaN(upd.getTime());
    const age = none ? null : Math.floor((Date.now() - upd.getTime()) / 86400000);
    const late = none || age > VALO_SEND_DAYS;
    info.className = 'sp-valo ' + (late ? 'is-late' : 'is-ok');
    info.innerHTML = none
      ? '<span class="sp-valo_dot">⚠️</span><span><b class="sp-valo_state">À déposer</b> — sans valorisation, vous ne pouvez imprimer aucune campagne.</span>'
      : `<span class="sp-valo_dot">${late ? '⚠️' : '✅'}</span><span><b class="sp-valo_state">${late ? 'À remplacer' : 'À jour'}</b> — déposée le ${esc(upd.toLocaleDateString('fr-FR', { dateStyle: 'long' }))} (${age} jour${age > 1 ? 's' : ''})`
        + (late ? `. Au-delà de ${VALO_SEND_DAYS} jours, vos campagnes ne sont plus accessibles.` : '.') + '</span>';
    el('spDrop').hidden = !late;
    el('spValoReplace').hidden = late;
  }
  async function onPortalValo(file) {
    if (window.GefecXps && GefecXps.isXps(file)) {          // XPS → PDF texte
      spValoMsg('Conversion XPS → PDF…', 'wait');
      try { file = await GefecXps.toPdf(file); }
      catch (x) { spValoMsg('Échec : XPS illisible — ' + (x.message || x), 'err'); return; }
    }
    const isPdf = (file.type === 'application/pdf') || /\.pdf$/i.test(file.name || '');
    if (!isPdf) { spValoMsg('Format invalide — un PDF ou un XPS est attendu.', 'err'); return; }
    spValoMsg('Vérification de la valorisation…', 'wait');
    try {
      let n = null;
      try { n = await countPdfEans(file); } catch (x) { throw new Error('ce PDF est illisible'); }
      if (n === 0) throw new Error("ce PDF ne contient aucun code EAN : ce n'est pas une valorisation du stock");
      spValoMsg('Envoi…', 'wait');
      const path = `${CURRENT.storeId}/valorisation.pdf`;
      const { error } = await sb.storage.from('valorisations').upload(path, file, { upsert: true, contentType: 'application/pdf' });
      if (error) throw new Error(error.message);
      const { error: merr } = await sb.from('valorisations').upsert({
        store_id: CURRENT.storeId, file_path: path, file_name: file.name, ean_count: n,
        updated_at: new Date().toISOString(), updated_by: CURRENT.userId,
      });
      if (merr) throw new Error(merr.message);
      spValoMsg(`Valorisation enregistrée ✓${n != null ? ` — ${n} EAN` : ''}`, 'ok');
      await renderPortalValo();
    } catch (e) { spValoMsg('Échec : ' + (e.message || e), 'err'); }
  }

  /* ---------- Création de compte magasin (sans session) ----------
     Nom du magasin, mot de passe, valorisation PDF : tout est
     obligatoire. Le PDF est relu ici pour vérifier qu'il contient bien des
     codes EAN (une valorisation), puis tout part à la fonction Edge
     « store-signup », qui crée le compte en une seule fois. */
  let suFile = null;
  function showSignup(on) {
    el('agForm').hidden = !!on;
    el('suForm').hidden = !on;
    el('agSubTitle').textContent = on ? 'Créer le compte de votre magasin' : 'Connexion';
    el('agErr').classList.remove('show'); el('suErr').classList.remove('show');
  }
  function suError(t) { const e = el('suErr'); e.textContent = t; e.classList.add('show'); }
  async function suPick(file) {
    if (file && window.GefecXps && GefecXps.isXps(file)) {  // XPS → PDF texte
      el('suDropT').textContent = 'Conversion XPS → PDF…';
      try { file = await GefecXps.toPdf(file); }
      catch (x) { suFile = null; el('suDropT').textContent = 'Déposez votre valorisation (PDF ou XPS)'; suError('XPS illisible — ' + (x.message || x)); return; }
    }
    const ok = file && ((file.type === 'application/pdf') || /\.pdf$/i.test(file.name || ''));
    if (!ok) { suFile = null; el('suDropT').textContent = 'Déposez votre valorisation (PDF ou XPS)'; suError('Format invalide — un PDF ou un XPS est attendu.'); return; }
    suFile = file;
    el('suErr').classList.remove('show');
    el('suDropT').textContent = '📄 ' + file.name;
    el('suDrop').classList.add('loaded');
  }
  async function countPdfEans(file) {
    const lib = window.pdfjsLib;
    if (!lib) return null;                    // pas de lecteur : la fonction vérifiera le format
    try { lib.GlobalWorkerOptions.workerSrc = lib.GlobalWorkerOptions.workerSrc || 'vendor/pdf.worker.min.js'; } catch (e) {}
    const pdf = await lib.getDocument({ data: await file.arrayBuffer() }).promise;
    const set = new Set();
    for (let i = 1; i <= pdf.numPages; i++) {
      const text = (await (await pdf.getPage(i)).getTextContent()).items.map(t => t.str).join(' ');
      (text.match(/\b\d{13}\b/g) || []).forEach(e => set.add(e));
    }
    return set.size;
  }
  async function onSignupSubmit(e) {
    e.preventDefault();
    el('suErr').classList.remove('show');
    const name = el('suName').value.trim().replace(/\s+/g, ' ');
    const pass = el('suPass').value, pass2 = el('suPass2').value;
    if (loginSlug(name).length < 2) return suError('Indiquez le nom de votre magasin.');
    if (pass.length < 8) return suError('Le mot de passe doit faire au moins 8 caractères.');
    if (pass !== pass2) return suError('Les deux mots de passe ne correspondent pas.');
    if (!suFile) return suError('La valorisation PDF est obligatoire.');

    const btn = el('suSubmit'); btn.disabled = true; btn.textContent = 'Vérification de la valorisation…';
    try {
      let n = null;
      try { n = await countPdfEans(suFile); } catch (x) { throw new Error('Ce PDF est illisible.'); }
      if (n === 0) throw new Error("Ce PDF ne contient aucun code EAN : ce n'est pas une valorisation du stock.");

      btn.textContent = 'Création du compte…';
      const fd = new FormData();
      fd.append('store_name', name);
      fd.append('password', pass);
      if (n != null) fd.append('ean_count', String(n));
      fd.append('file', suFile, suFile.name || 'valorisation.pdf');
      const res = await fetch(`${cfg.SUPABASE_URL}/functions/v1/store-signup`, {
        method: 'POST', headers: { apikey: cfg.SUPABASE_KEY, Authorization: `Bearer ${cfg.SUPABASE_KEY}` }, body: fd,
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok || !out.ok) throw new Error(out.error || `Création impossible (HTTP ${res.status}).`);

      btn.textContent = 'Connexion…';
      const { error } = await sb.auth.signInWithPassword({ email: `${out.login}@${cfg.EMAIL_DOMAIN || 'gefec.local'}`, password: pass });
      if (error) throw new Error('Compte créé — connectez-vous avec le nom du magasin.');
      await onAuthed();
    } catch (ex) {
      suError(ex.message || String(ex));
    } finally {
      btn.disabled = false; btn.textContent = 'Créer mon compte';
    }
  }

  // Ruban de statut : valorisation + documents partagés (chips inline)
  async function renderHomeStatus() {
    const slot = el('srDocs');
    const ribbon = el('statusRibbon');
    if (!slot || !CURRENT) return;
    // Le ruban est un outil de pilotage : il n'a d'intérêt que pour
    // l'administrateur. La boucle des documents partagés, elle, tourne pour
    // tout le monde — c'est elle qui diffuse le numéro de média aux outils.
    const pourAdmin = CURRENT.role === 'admin';
    const chips = [];

    // (la pastille « Valorisation » ne concernait que le magasin, qui ne voit
    //  plus le ruban : son état lui est rappelé par le portail de dépôt)

    const labels = { 'plan-promo-tv': 'Plan promo TV', 'plan-promo-pem': 'Plan promo PEM', 'plan-promo-star': 'Produits Star', 'plan-premier-prix': '1er Prix', 'affiches-cetelem': 'CETELEM', 'medias-soldes': 'Soldes', 'medias-vp': 'Ventes privées' };
    for (const id of Object.keys(SHARED)) {
      if (!labels[id]) continue; // document hérité : pas de pastille dédiée
      const meta = await fetchSharedMeta(id);
      if (meta && meta.file_path && meta.updated_at) {
        let labelName = labels[id];
        if (id === 'affiches-cetelem' && meta.mediaNum) {
          labelName = `CETELEM (Média ${meta.mediaNum})`;
          window.CETELEM_MEDIA_NUM = meta.mediaNum;
          broadcastMediaNum(meta.mediaNum);
        }
        chips.push({ st: 'ok', name: labelName, val: new Date(meta.updated_at).toLocaleDateString('fr-FR') });
      } else {
        chips.push({ st: 'none', name: labels[id], val: 'non publié' });
      }
    }

    slot.innerHTML = chips.map(c =>
      `<div class="sr-chip"><span class="sr-dot ${c.st}"></span><span class="sr-name">${esc(c.name)}</span><span class="sr-sep">·</span><span>${esc(c.val)}</span></div>`
    ).join('');
    if (ribbon) ribbon.hidden = !pourAdmin;
  }

  function showGate() { const g = el('authGate'); if (g) g.classList.remove('hide'); }
  function hideGate() { const g = el('authGate'); if (g) g.classList.add('hide'); }

  /* ---------- Aide & support ---------- */
  const SUPPORT_EMAIL = 'remi.schaff@gmail.com';
  let lastError = '';
  window.addEventListener('error', e => { lastError = (e && e.message ? e.message : String(e)) + (e && e.filename ? ' @ ' + e.filename.split('/').pop() + ':' + e.lineno : ''); });
  window.addEventListener('unhandledrejection', e => { try { lastError = 'Promesse rejetée : ' + (e.reason && e.reason.message ? e.reason.message : e.reason); } catch (x) {} });

  function openHelp() { el('helpModal').classList.add('show'); }
  function reportProblem() {
    const who = CURRENT ? `${CURRENT.display_name || CURRENT.username || '?'} (${ROLE_LABEL[CURRENT.role] || CURRENT.role}${CURRENT.storeId ? ', magasin ' + CURRENT.storeId : ''})` : 'non connecté';
    let base = 'inconnue';
    try {
      const b = window.BASE_ECO;
      if (b && b.data) {
        const eco = Object.keys(b.data).length;
        const refs = b.info ? Object.keys(b.info).length : eco;
        base = refs + ' réf. (dont ' + eco + ' avec éco-participation), données du '
             + ((window.BASE_PHOTO || b.updated) ? new Date(window.BASE_PHOTO || b.updated).toLocaleDateString('fr-FR') : '?')
             + (window.BASE_CHECKED ? ', source vérifiée le ' + new Date(window.BASE_CHECKED).toLocaleDateString('fr-FR') : '');
      }
    } catch (e) {}
    const lines = [
      'Bonjour Rémi,', '',
      'Je rencontre le problème suivant :', '', '(décrivez ici ce qui se passe)', '',
      '-------------------------------------------',
      'Infos techniques (ne pas effacer) :',
      '• Utilisateur : ' + who,
      '• Date : ' + new Date().toLocaleString('fr-FR'),
      '• Page : ' + location.href,
      '• Base NOSICA : ' + base,
      '• Navigateur : ' + navigator.userAgent,
      '• Dernière erreur technique : ' + (lastError || 'aucune'),
    ];
    const subject = 'Outil Promo GEFEC — signalement' + (CURRENT && CURRENT.storeId ? ' (magasin ' + CURRENT.storeId + ')' : '');
    window.location.href = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join('\n'))}`;
  }

  /* ---------- Valorisation : cloud <-> outils ---------- */
  let loadedStoreValo = null;
  function valoPath(storeId) { return `${storeId}/valorisation.pdf`; }

  async function loadStoreValo(storeId, silent) {
    try {
      const { data, error } = await sb.storage.from('valorisations').download(valoPath(storeId));
      if (error || !data) { if (!silent) toast('Aucune valorisation enregistrée pour ce magasin.'); return false; }
      const file = new File([data], `valorisation-${storeId}.pdf`, { type: 'application/pdf' });
      if (window.setValoFile) await window.setValoFile(file, { fromCloud: true });
      loadedStoreValo = storeId;
      toast('Valorisation chargée depuis le cloud ✓');
      return true;
    } catch (e) { if (!silent) toast('Échec du chargement : ' + e.message, true); return false; }
  }

  // date de dernier dépôt de la valorisation d'un magasin (métadonnées, sinon Storage)
  async function getValoUpdatedAt(storeId) {
    try {
      const { data } = await sb.from('valorisations').select('updated_at').eq('store_id', storeId).maybeSingle();
      if (data && data.updated_at) return new Date(data.updated_at);
    } catch (e) {}
    try {
      const { data: files } = await sb.storage.from('valorisations').list(String(storeId), { limit: 100 });
      const f = (files || []).find(x => x.name === 'valorisation.pdf');
      if (f) return new Date(f.updated_at || f.created_at);
    } catch (e) {}
    return null;
  }

  // appelé par le moteur quand un utilisateur dépose une valorisation
  window.onValoLocallySet = async function (file, eanCount) {
    loadedStoreValo = CURRENT?.storeId || null;
    if (CURRENT && CURRENT.role === 'admin') {               // valorisation de l'admin : mémorisée
      try { await saveMyValo(file, eanCount); toast(CURRENT.storeId ? `Valorisation de votre magasin (${CURRENT.storeId}) enregistrée ✓` : 'Votre valorisation est mémorisée ✓'); }
      catch (e) { toast('Valorisation non mémorisée : ' + (e.message || e), true); }
      return;
    }
    if (!CURRENT || CURRENT.role !== 'store' || !CURRENT.storeId) return; // seuls les magasins sauvegardent
    // 1) le fichier (essentiel)
    try {
      const { error } = await sb.storage.from('valorisations')
        .upload(valoPath(CURRENT.storeId), file, { upsert: true, contentType: 'application/pdf' });
      if (error) throw error;
    } catch (e) {
      toast('Sauvegarde cloud impossible : ' + (e.message || e), true);
      document.dispatchEvent(new CustomEvent('gefec:valo-error', { detail: { message: e.message || String(e) } }));
      return;
    }
    // 2) les métadonnées (best-effort : n'empêche pas la sauvegarde du fichier)
    try {
      await sb.from('valorisations').upsert({
        store_id: CURRENT.storeId, file_path: valoPath(CURRENT.storeId),
        file_name: file.name, ean_count: eanCount,
        updated_at: new Date().toISOString(), updated_by: CURRENT.userId,
      });
    } catch (e) { /* métadonnées facultatives */ }
    toast('Valorisation enregistrée dans le cloud ✓');
    // le portail « valorisation à jour » attend ce signal pour s'effacer
    document.dispatchEvent(new CustomEvent('gefec:valo-saved'));
  };

  /* ---------- Documents partagés publiés par l'admin ----------
     Même bucket "shared" + table "shared_docs" pour les documents communs :
     plans promo TV et PEM (Étiquettes), affiches CETELEM, fichiers Média
     Centrale (Soldes). L'ancien document unique 'plan-promo' (avant la
     séparation TV/PEM) est conservé en lecture seule pour la transition :
     il n'apparaît plus dans le panneau admin et n'est chargé que si aucun
     des deux nouveaux plans n'est publié (l'outil Étiquettes reconnaît
     alors lui-même le type TV/PEM de chaque PDF). */
  const SHARED = {
    'plan-promo-tv':    { name: 'Plan promo TV',           hint: 'PDF de la centrale, ou ZIP (plan + affiches déjà faites). Contrôlé avant publication.', check: 'tv', accept: 'application/pdf,.pdf,.zip,application/zip,.xlsx,.xls,.csv', frameSel: '.tool-frame[data-src="etiquette.html"]', input: 'filePromoTv', multi: true },
    'plan-promo-pem':   { name: 'Plan promo PEM',          hint: 'PDF de la centrale, ou ZIP (plan + affiches déjà faites). Contrôlé avant publication.', check: 'pem', accept: 'application/pdf,.pdf,.zip,application/zip,.xlsx,.xls,.csv', frameSel: '.tool-frame[data-src="etiquette.html"]', input: 'filePromoPem', multi: true },
    // Produits Star : fichier EXCEL (pas PDF), un seul fichier — la sélection
    // nationale de produits star, croisée avec la valorisation du magasin ;
    // n'imprime que le masque officiel PROMO DU MOMENT (repère ★ sur l'affiche).
    'plan-promo-star':  { name: 'Plan Produits Star (fichier Excel)', check: 'star', accept: '.xlsx,.xls,.csv', frameSel: '.tool-frame[data-src="etiquette.html"]', input: 'filePromoStar' },
    // Listes 1er Prix : fichiers EXCEL (un par univers : Électro, Meuble &
    // Déco…), servis à l'outil dédié « Affiches 1er Prix » et croisés avec
    // la valorisation du magasin. Masque 1ER PRIX, jamais de prix barré.
    'plan-premier-prix': { name: 'Listes 1er Prix (fichiers Excel)', check: 'premier', accept: '.xlsx,.xls,.zip', frameSel: '.tool-frame[data-src^="etiquette.html?plan=premier"]', input: 'filePromoPremier', multi: true },
    'plan-promo':       { name: 'Plan promo (ancien format unique)', accept: 'application/pdf,.pdf', frameSel: '.tool-frame[data-src="etiquette.html"]', input: 'filePromo', multi: true, legacy: true },
    'affiches-cetelem': { name: 'Affiches CETELEM (dépliant PDF ou ZIP)', accept: '.pdf,application/pdf,.zip,application/zip', frameSel: '.tool-frame[data-tpl="tool-match"]', input: 'file2', multi: true, hasMediaNum: true },
    'medias-soldes':    { name: 'Médias SOLDES — fichier centrale (ZIP)', hint: "Uniquement les médias des Soldes. Utilisé par l'outil Soldes et par le site directeurs (case Soldes).", accept: '.pdf,.zip', frameSel: '.tool-frame[data-tpl="tool-solde"]', input: 'mc-input', multi: true },
    // Médias VENTES PRIVÉES : servis au seul site directeurs (vp-soldes-but),
    // jamais téléchargés par la Boîte à Outils (noInject)
    'medias-vp':        { name: 'Médias VENTES PRIVÉES — fichier centrale (ZIP)', hint: 'Uniquement les médias des Ventes privées. Utilisé par le site directeurs (case Vente privée).', accept: '.pdf,.zip', frameSel: '.tool-frame[data-tpl="tool-vp-aucun"]', input: 'mc-input', multi: true, noInject: true },
  };
  const MODULE_DOC = { etiquette: ['plan-promo-tv', 'plan-promo-pem', 'plan-promo-star'], premier: 'plan-premier-prix', match: 'affiches-cetelem', solde: 'medias-soldes' };
  const sharedFiles = {};      // id -> [File, ...] chargés (1 pour les docs simples, N pour multi)
  const sharedLoadedAt = {};   // id -> updated_at injecté
  let modOkAction = null;

  function extOf(name) { const m = String(name || '').match(/\.([a-z0-9]+)$/i); return m ? '.' + m[1].toLowerCase() : ''; }
  function pathFor(id, fileName) { return id + (extOf(fileName) || (id === 'affiches-cetelem' ? '.zip' : '.pdf')); }
  function folderFor(id) { return id + '/'; } // documents multi-fichiers : un dossier par id
  const isFolder = p => typeof p === 'string' && p.endsWith('/');
  const safeName = n => String(n || 'fichier').replace(/[^\w.\-]+/g, '_');
  // liste les fichiers d'un dossier du bucket "shared"
  async function listShared(prefix) {
    try {
      const { data } = await sb.storage.from('shared').list(prefix.replace(/\/$/, ''), { limit: 200 });
      return (data || []).filter(f => f && f.name && f.id !== null).map(f => prefix.replace(/\/$/, '') + '/' + f.name);
    } catch (e) { return []; }
  }

  function broadcastMediaNum(mediaNum) {
    const num = String(mediaNum || '').trim();
    window.CETELEM_MEDIA_NUM = num;
    try {
      const matchCard = document.querySelector('.tool-card[data-tool="match"]');
      if (matchCard) {
        const sub = matchCard.querySelector('.tc-sub');
        if (sub) sub.textContent = num ? `Dépliant Média ${num} · A5 / A4` : 'Dépliant PDF · A5 / A4';
      }
      const matchTab = document.querySelector('.tab[data-tab="match"]');
      if (matchTab) {
        matchTab.innerHTML = `<span class="dot"></span>Affiches CETELEM${num ? ` <span style="font-size:10.5px;opacity:.9;font-weight:700">(${esc(num)})</span>` : ''}`;
      }
    } catch (e) {}
    document.querySelectorAll('.tool-frame').forEach(frame => {
      try {
        if (frame.contentWindow) {
          if (typeof frame.contentWindow.setMediaNum === 'function') {
            frame.contentWindow.setMediaNum(num);
          }
          frame.contentWindow.postMessage({ type: 'gefec:medianum', mediaNum: num }, '*');
        }
      } catch (e) {}
    });
  }

  async function fetchSharedMeta(id) {
    try {
      const { data } = await sb.from('shared_docs').select('file_path, file_name, updated_at').eq('id', id).maybeSingle();
      if (!data) return null;
      let mediaNum = '';
      const m = String(data.file_name || '').match(/^[mM][ée]dia\s*([0-9a-zA-Z_-]+)\s*[·–—:\-]/i);
      if (m) mediaNum = m[1];
      if (id === 'affiches-cetelem') {
        try {
          const { data: bData } = await sb.storage.from('shared').download('affiches-cetelem_meta.json');
          if (bData) {
            const txt = await bData.text();
            const j = JSON.parse(txt);
            if (j && j.mediaNum) mediaNum = String(j.mediaNum).trim();
          }
        } catch (ex) {}
      }
      return { ...data, mediaNum };
    } catch (e) { return null; }
  }
  async function injectSharedInto(id, frame) {
    const files = sharedFiles[id], cfg = SHARED[id];
    if (!files || !files.length || !cfg || !frame || frame['__inj_' + id]) return;
    let win, doc;
    try { win = frame.contentWindow; doc = frame.contentDocument; } catch (e) { return; }
    if (!win || !doc) return;
    const input = doc.getElementById(cfg.input);
    if (!input) return;
    frame['__inj_' + id] = true; // marquer tôt (injection async) pour éviter les doublons
    try {
      const dt = new win.DataTransfer();
      // Reconstruire CHAQUE fichier DANS le realm de l'iframe : sinon JSZip échoue
      // (instanceof Blob/ArrayBuffer faux d'un contexte JS à l'autre).
      for (const f of files) {
        const buf = await f.arrayBuffer();
        const ab = new win.ArrayBuffer(buf.byteLength);
        new win.Uint8Array(ab).set(new Uint8Array(buf));
        dt.items.add(new win.File([ab], f.name || cfg.input, { type: f.type || '' }));
      }
      input.files = dt.files;
      input.dispatchEvent(new win.Event('change', { bubbles: true }));
      try { if (typeof win.syncUserRole === 'function') win.syncUserRole(); } catch (e) {}
      if (id === 'affiches-cetelem' && window.CETELEM_MEDIA_NUM) {
        try { if (typeof win.setMediaNum === 'function') win.setMediaNum(window.CETELEM_MEDIA_NUM); } catch (e) {}
      }
    } catch (e) { frame['__inj_' + id] = false; }
  }
  // un document partagé peut concerner plusieurs outils (ex. la base article,
  // utilisée par Plan Promo ET par Promo Perso) : on injecte dans chaque cadre
  function tryInjectShared(id) {
    const cfg = SHARED[id]; if (!cfg) return;
    document.querySelectorAll(cfg.frameSel).forEach(frame => {
      injectSharedInto(id, frame);                            // si déjà chargé
      if (frame['__lis_' + id]) return;                       // un seul écouteur par cadre
      frame['__lis_' + id] = true;
      frame.addEventListener('load', () => injectSharedInto(id, frame)); // au prochain chargement
    });
  }
  async function ensureSharedLoaded(id, meta) {
    if (!meta || !meta.file_path) return;
    if (sharedFiles[id] && sharedFiles[id].length && sharedLoadedAt[id] === meta.updated_at) return; // déjà à jour
    try {
      // chemins à télécharger : dossier (multi) -> tous les fichiers (ordre stable) ; sinon le fichier unique
      const paths = isFolder(meta.file_path) ? (await listShared(meta.file_path)).sort() : [meta.file_path];
      if (!paths.length) return;
      const out = [];
      for (const p of paths) {
        const { data, error } = await sb.storage.from('shared').download(p);
        if (error || !data) continue;
        // nom d'affichage : on retire le préfixe d'ordre "NN_" ajouté au stockage
        const nm = (p.split('/').pop() || id).replace(/^\d+_/, '');
        out.push(new File([data], nm || id, { type: data.type || '' }));
      }
      if (!out.length) return;
      sharedFiles[id] = out;
      sharedLoadedAt[id] = meta.updated_at;
      document.querySelectorAll('.tool-frame').forEach(fr => { fr['__inj_' + id] = false; });
      tryInjectShared(id);
    } catch (e) {}
  }
  async function loadAllSharedDocs() {
    const metas = {};
    for (const id of Object.keys(SHARED)) metas[id] = await fetchSharedMeta(id);
    // migration : l'ancien plan promo unique n'est chargé que si NI le plan TV
    // NI le plan PEM n'est publié — sinon il ferait doublon dans l'outil
    const hasNewPlans = ['plan-promo-tv', 'plan-promo-pem'].some(id => metas[id] && metas[id].file_path);
    for (const id of Object.keys(SHARED)) {
      if (SHARED[id].legacy && hasNewPlans) continue;
      if (SHARED[id].noInject) continue;
      if (metas[id]) await ensureSharedLoaded(id, metas[id]);
    }
  }

  /* ---------- Corrections du plan publié (administrateur) ----------
     L'outil Plan Promo appelle gefecSavePlanCorrection() à chaque prix /
     libellé corrigé dans le tableau d'un plan publié. Les corrections sont
     rangées dans « 99_gefec-corrections.json », DANS le dossier du plan :
     magasins et site directeurs « Campagnes » relisent ce dossier et les
     réappliquent. Republier le plan vide le dossier, donc les corrections. */
  const CORR_NAME = 'gefec-corrections.json';
  const corrState = {};        // docId -> { rows, timer }
  async function corrRows(docId) {
    if (corrState[docId]) return corrState[docId].rows;
    let rows = {};
    const f = (sharedFiles[docId] || []).find(x => String(x.name || '').endsWith(CORR_NAME));
    if (f) { try { rows = JSON.parse(await f.text()).rows || {}; } catch (e) {} }
    corrState[docId] = { rows, timer: null };
    return rows;
  }
  async function flushCorrections(docId) {
    const st = corrState[docId]; if (!st) return;
    const body = JSON.stringify({ version: 1, updated_at: new Date().toISOString(), rows: st.rows }, null, 1);
    const blob = new Blob([body], { type: 'application/json' });
    try {
      const { error } = await sb.storage.from('shared').upload(folderFor(docId) + '99_' + CORR_NAME, blob, { upsert: true, contentType: 'application/json', cacheControl: '0' });
      if (error) throw error;
      // nouvelle date de publication : magasins et site « Campagnes » relisent le plan
      const now = new Date().toISOString();
      const { data: row, error: e2 } = await sb.from('shared_docs').update({ updated_at: now, updated_by: CURRENT.userId })
        .eq('id', docId).select('updated_at').maybeSingle();
      if (e2) throw e2;
      // copie locale à jour, sans recharger l'outil ouvert
      const file = new File([blob], CORR_NAME, { type: 'application/json' });
      sharedFiles[docId] = (sharedFiles[docId] || []).filter(x => !String(x.name || '').endsWith(CORR_NAME)).concat(file);
      // date telle que la base la renvoie : l'outil ouvert n'est pas rechargé pour rien
      sharedLoadedAt[docId] = (row && row.updated_at) || now;
      document.dispatchEvent(new CustomEvent('gefec:corrections-saved', { detail: { docId } }));
      return true;
    } catch (e) {
      toast('Corrections non enregistrées : ' + ((e && e.message) || e), true);
      return false;
    }
  }
  /* Les corrections ne partent PAS à chaque saisie (chaque envoi relisait le
     plan et rafraîchissait l'écran) : elles s'accumulent ici, et la console
     propose « 💾 Enregistrer les corrections (n) » en fin de travail. */
  const corrPending = {};      // docId -> { rowKey: { champ: valeur } }
  const pendingCount = () => Object.values(corrPending).reduce((n, r) => n + Object.keys(r).length, 0);
  const notifyPending = () => document.dispatchEvent(new CustomEvent('gefec:corrections-pending', { detail: { count: pendingCount() } }));
  window.gefecSavePlanCorrection = function (docId, rowKey, field, value) {
    if (!CURRENT || CURRENT.role !== 'admin' || !SHARED[docId] || !SHARED[docId].multi) return;
    const rows = corrPending[docId] || (corrPending[docId] = {});
    rows[rowKey] = Object.assign(rows[rowKey] || {}, { [field]: value === undefined ? null : value });
    notifyPending();
  };
  async function commitCorrections() {
    let ok = true, n = 0;
    for (const docId of Object.keys(corrPending)) {
      const pend = corrPending[docId];
      if (!Object.keys(pend).length) { delete corrPending[docId]; continue; }
      const cur = await corrRows(docId);
      for (const [k, v] of Object.entries(pend)) cur[k] = Object.assign(cur[k] || {}, v);
      if (await flushCorrections(docId)) { n += Object.keys(pend).length; delete corrPending[docId]; }
      else ok = false;
    }
    notifyPending();
    if (ok && n) toast(`${n} correction(s) enregistrée(s) dans les plans publiés ✓`);
    return ok;
  }
  window.addEventListener('beforeunload', (e) => {
    if (pendingCount()) { e.preventDefault(); e.returnValue = ''; }
  });
  // corrections saisies AVANT publication (écran « Publier ») : enregistrées d'un bloc
  async function savePlanCorrections(docId, rows) {
    if (!rows || !Object.keys(rows).length) return;
    const cur = await corrRows(docId);
    for (const [k, v] of Object.entries(rows)) cur[k] = Object.assign(cur[k] || {}, v);
    await flushCorrections(docId);
  }

  /* ---------- Accès de la console administrateur (admin-console.js) ---------- */
  window.GefecAdmin = {
    get sb() { return sb; },
    get current() { return CURRENT; },
    get myValo() { return MY_VALO; },
    SHARED,
    files: (id) => sharedFiles[id] || [],
    fetchMeta: (id) => fetchSharedMeta(id),
    ensureLoaded: async (id) => { const m = await fetchSharedMeta(id); if (m) await ensureSharedLoaded(id, m); return m; },
    exportFrame: () => getExportFrame(),
    publish: (id, files, mediaNum) => publishSharedFiles(id, files, mediaNum),
    saveCorrections: (docId, rows) => savePlanCorrections(docId, rows),
    saveCorrection: (docId, rowKey, field, value) => window.gefecSavePlanCorrection(docId, rowKey, field, value),
    pendingCorrections: (docId) => corrPending[docId] || {},
    pendingCount: () => pendingCount(),
    commitCorrections: () => commitCorrections(),
    unpublish: (id) => unpublishShared(id),
    dropCorrections: () => { for (const k of Object.keys(corrPending)) delete corrPending[k]; notifyPending(); },
    openSection: (s) => openAdmin(s),
    openStores: () => openStores(),
    toast: (m, err) => toast(m, err),
  };

  function relAge(dt) {
    const days = Math.floor((Date.now() - dt.getTime()) / 86400000);
    if (days <= 0) return "aujourd'hui";
    if (days === 1) return 'il y a 1 jour';
    if (days < 7) return `il y a ${days} jours`;
    const w = Math.floor(days / 7);
    return w === 1 ? 'il y a 1 semaine' : `il y a ${w} semaines`;
  }
  const MODULE_TITLE = {
    etiquette: '🏷️ Plans Promo TV, PEM & Star',
    match: '📄 Affiches CETELEM',
    solde: '🧮 Soldes — Média Centrale',
    premier: '🥇 Affiches 1er Prix',
  };
  const MODULE_NOTE = {
    etiquette: "Chaque plan publié est déjà chargé dans son onglet (TV / PEM / Star) avec la valorisation de votre magasin : vous pouvez croiser et imprimer directement. Si vous avez une version plus récente, déposez-la dans l'étape « Chargez vos fichiers » : elle sera reconnue et rangée dans le bon onglet.",
    match: "Le dépliant CETELEM publié par la centrale est déjà chargé dans l'outil : vous pouvez générer vos affiches directement. Déposez votre propre dépliant (PDF ou ZIP) si vous en avez un plus récent.",
    solde: "Le fichier de la centrale est déjà chargé. Déposez vos deux regroupements (Verrou et Vieux stock) : le listing se génère tout seul.",
    premier: "Les listes 1er Prix publiées sont déjà croisées avec la valorisation de votre magasin : vos affiches 1ER PRIX sont prêtes à imprimer.",
  };
  const MODULE_NOTE_EMPTY = {
    etiquette: "Aucun plan promo publié pour le moment. Vous pouvez déposer vos propres plans promo TV et PEM dans l'outil (le plan Produits Star est un fichier Excel, à déposer dans son propre onglet).",
    match: "Aucun dépliant CETELEM publié par l'administrateur. Vous pouvez déposer votre propre dépliant (PDF de la centrale ou ZIP) dans l'outil.",
    solde: "Le fichier de la centrale n'est pas encore publié : le listing ne peut pas être généré pour l'instant.",
    premier: "Aucune liste 1er Prix publiée par l'administrateur pour le moment.",
  };

  // Pop-up affiché UNE fois (par session, par module) à l'ouverture d'un outil
  let moduleSeen = {};
  async function showModulePopup(name, ids) {
    ids = [].concat(ids);
    el('modTitle').textContent = MODULE_TITLE[name] || SHARED[ids[0]].name;
    el('modBody').innerHTML = '<div class="gempty">Vérification…</div>';
    modOkAction = () => { moduleSeen[name] = true; if (window.switchView) window.switchView(name); };
    el('modModal').classList.add('show');
    const lines = [];
    let published = 0;
    for (const id of ids) {
      const meta = await fetchSharedMeta(id);
      if (meta) await ensureSharedLoaded(id, meta); // récupère la dernière version éventuelle
      if (meta && meta.file_path && meta.updated_at) {
        published++;
        const dt = new Date(meta.updated_at);
        const dateStr = dt.toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' });
        lines.push(`<div class="promo-ok">✅ ${esc(SHARED[id].name)} — chargé</div>
          <div class="promo-info"><b>Mis en ligne le :</b> ${esc(dateStr)} <span class="promo-age">(${esc(relAge(dt))})</span></div>`);
      } else {
        lines.push(`<div class="promo-warn">⚠️ ${esc(SHARED[id].name)} — non publié par l'administrateur</div>`);
      }
    }
    // transition : ancien plan promo unique encore publié à la place des deux nouveaux
    if (name === 'etiquette' && !published) {
      const legacy = await fetchSharedMeta('plan-promo');
      if (legacy && legacy.file_path) {
        published++;
        lines.push(`<div class="promo-info">ℹ️ L'ancien plan promo (format unique) est chargé : chaque PDF est reconnu (TV ou PEM) et rangé dans son onglet.</div>`);
      }
    }
    el('modBody').innerHTML = lines.join('') +
      `<div class="promo-note">${(published ? MODULE_NOTE[name] : MODULE_NOTE_EMPTY[name]) || ''}</div>`;
  }
  // Portail consulté par le moteur avant d'ouvrir un outil
  window.moduleGate = function (name) {
    if (isStoreUser()) return true;       // magasin : aucun outil, aucun pop-up
    // administrateur : l'état des documents est sur son tableau de bord,
    // aucun pop-up ne vient retarder l'ouverture d'un outil
    if (CURRENT && CURRENT.role === 'admin') return true;
    const ids = MODULE_DOC[name];
    if (!ids) return true;                // module sans document partagé
    if (moduleSeen[name]) return true;    // déjà vu cette session
    showModulePopup(name, ids);
    return false;
  };

  /* ---------- Publication des documents partagés (admin) ----------
     Fichiers déposés dans le bucket « shared », fiche shared_docs mise à
     jour, outils ouverts rechargés. Utilisée par l'écran « Publier les
     plans » de la console admin (le seul endroit où l'on publie).
     Lève une erreur en cas d'échec (l'appelant l'affiche). */
  async function publishSharedFiles(id, files, mediaNum) {
    const cfg = SHARED[id];
    if (!cfg) throw new Error('document inconnu : ' + id);
    mediaNum = String(mediaNum || '').trim().replace(/^[mM][ée]dia\s*/i, '').trim();
    {
      if (cfg.multi) {
        // document multi-fichiers : un dossier par id. On remplace tout le jeu.
        const old = await listShared(folderFor(id));
        if (old.length) { try { await sb.storage.from('shared').remove(old); } catch (e) {} }
        let i = 0;
        for (const f of files) {
          const p = folderFor(id) + String(i++).padStart(2, '0') + '_' + safeName(f.name);
          const { error } = await sb.storage.from('shared').upload(p, f, { upsert: true, contentType: f.type || undefined });
          if (error) throw error;
        }
        const displayName = (mediaNum ? `Média ${mediaNum} · ` : '') + (files.length + ' fichier(s)');
        await sb.from('shared_docs').upsert({
          id, file_path: folderFor(id), file_name: displayName,
          updated_at: new Date().toISOString(), updated_by: CURRENT.userId,
        });
        sharedFiles[id] = files; delete corrState[id];   // nouveau plan : corrections remises à zéro
        if (corrPending[id]) { delete corrPending[id]; notifyPending(); }
      } else {
        const f = files[0];
        const path = pathFor(id, f.name);
        const { error } = await sb.storage.from('shared').upload(path, f, { upsert: true, contentType: f.type || undefined });
        if (error) throw error;
        const displayName = (mediaNum ? `Média ${mediaNum} · ` : '') + f.name;
        await sb.from('shared_docs').upsert({
          id, file_path: path, file_name: displayName,
          updated_at: new Date().toISOString(), updated_by: CURRENT.userId,
        });
        sharedFiles[id] = [f];
      }
      if (id === 'affiches-cetelem') {
        try {
          const metaPayload = JSON.stringify({ mediaNum, updatedAt: new Date().toISOString() });
          await sb.storage.from('shared').upload('affiches-cetelem_meta.json', new Blob([metaPayload], { type: 'application/json' }), { upsert: true });
        } catch (e) {}
        window.CETELEM_MEDIA_NUM = mediaNum;
        broadcastMediaNum(mediaNum);
      }
      sharedLoadedAt[id] = null;
      document.querySelectorAll('.tool-frame').forEach(fr => { fr['__inj_' + id] = false; });
      tryInjectShared(id);
      const mediaLabel = mediaNum ? ` (Média ${mediaNum})` : '';
      toast(cfg.name + mediaLabel + (files.length > 1 ? ` (${files.length} fichiers)` : '') + ' publié pour tous les magasins ✓');
      document.dispatchEvent(new CustomEvent('gefec:shared-published', { detail: { id } }));
    }
  }

  // retire un document pour tous les magasins (console admin : « Retirer »)
  async function unpublishShared(id) {
    const cfg = SHARED[id];
    const meta = await fetchSharedMeta(id);
    if (!meta || !meta.file_path) { toast('Aucun document à retirer pour ' + cfg.name + '.'); return false; }
    try {
      // supprime le(s) fichier(s) : dossier complet (multi) ou fichier unique
      const toRemove = isFolder(meta.file_path) ? await listShared(meta.file_path) : [meta.file_path];
      if (toRemove.length) {
        const { error: eRm } = await sb.storage.from('shared').remove(toRemove);
        if (eRm) throw eRm;
      }
      if (id === 'affiches-cetelem') {
        try { await sb.storage.from('shared').remove(['affiches-cetelem_meta.json']); } catch(e) {}
        window.CETELEM_MEDIA_NUM = '';
        broadcastMediaNum('');
      }
      // On "vide" la fiche (file_path = '') plutôt que de la supprimer : l'UPDATE
      // est autorisé par les policies existantes, aucune migration SQL requise.
      // Un document à file_path vide est traité partout comme « non publié ».
      await clearSharedDoc(id);
      forgetShared(id);
      toast(cfg.name + ' retiré pour tous les magasins.');
      document.dispatchEvent(new CustomEvent('gefec:shared-published', { detail: { id } }));
      return true;
    } catch (e) {
      toast('Échec du retrait : ' + (e.message || e), true);
      return false;
    }
  }

  // vide la fiche du document (= « non publié » partout)
  async function clearSharedDoc(id) {
    const { data, error } = await sb.from('shared_docs')
      .update({ file_path: '', file_name: '', updated_at: new Date().toISOString(), updated_by: CURRENT.userId })
      .eq('id', id).select();
    if (error) throw error;
    if (!data || !data.length) throw new Error('retrait refusé par la base (droits administrateur requis)');
  }
  // oublie la version en cache locale du document
  function forgetShared(id) {
    delete sharedFiles[id]; delete sharedLoadedAt[id]; delete corrState[id];
    document.querySelectorAll('.tool-frame').forEach(fr => { fr['__inj_' + id] = false; });
  }

  /* ---------- Masques personnalisés partagés (admin) ----------
     Stockés dans le bucket "shared" : images masks/<id>/a4|a5.<ext>,
     index masks/manifest.json. Aucune table SQL supplémentaire requise. */
  const MASK_MANIFEST = 'masks/manifest.json';
  let customMasksData = null; // [{id,name,calage,a4:dataURL,a5:dataURL}] côté client

  function slugify(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(new RegExp('[\\u0300-\\u036f]', 'g'), '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'masque';
  }
  function blobToDataURL(blob) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
  }
  async function loadMaskManifest() {
    try {
      // lecture sans cache (URL signée + horodatage) : download() pouvait
      // renvoyer l'ancien manifeste et faire « disparaître » un masque publié
      let arr = null;
      const s = await sb.storage.from('shared').createSignedUrl(MASK_MANIFEST, 60);
      if (s.data && s.data.signedUrl) {
        const r = await fetch(s.data.signedUrl + '&t=' + Date.now(), { cache: 'no-store' });
        if (r.ok) arr = await r.json();
      }
      if (!arr) {
        const { data, error } = await sb.storage.from('shared').download(MASK_MANIFEST);
        if (error || !data) return [];
        arr = JSON.parse(await data.text());
      }
      return Array.isArray(arr.masks) ? arr.masks : [];
    } catch (e) { return []; }
  }
  async function saveMaskManifest(masks) {
    const blob = new Blob([JSON.stringify({ masks })], { type: 'application/json' });
    const { error } = await sb.storage.from('shared').upload(MASK_MANIFEST, blob, { upsert: true, contentType: 'application/json', cacheControl: '0' });
    if (error) throw error;
  }

  // masks fourni = liste déjà connue (juste après publication/suppression) :
  // évite de relire le manifeste, dont le téléchargement peut renvoyer
  // l'ancienne version encore en cache
  async function refreshMasksList(masks) {
    const host = el('masksList'); if (!host) return;
    if (!Array.isArray(masks)) masks = await loadMaskManifest();
    if (!masks.length) { host.innerHTML = '<div class="gempty">Aucun masque personnalisé publié.</div>'; return; }
    host.innerHTML = masks.map(m => `
      <div class="grow">
        <span class="tagrole">Masque</span>
        <div class="gr-main"><b>${esc(m.name)}</b>
          <div class="gr-sub">A4${m.a5 ? ' + A5' : ''} · publié le ${m.updated_at ? new Date(m.updated_at).toLocaleDateString('fr-FR') : '—'}</div></div>
        <button data-viewmask="${esc(m.id)}">👁 Voir</button>
        <button class="danger" data-delmask="${esc(m.id)}" data-name="${esc(m.name)}">Supprimer</button>
      </div>`).join('');
    host.querySelectorAll('[data-viewmask]').forEach(b => b.addEventListener('click', () => {
      const m = masks.find(x => x.id === b.dataset.viewmask);
      if (m) openMaskPreview(m);
    }));
    host.querySelectorAll('[data-delmask]').forEach(b => b.addEventListener('click', () => onDeleteMask(b.dataset.delmask, b.dataset.name)));
  }

  /* Pop-up d'aperçu d'un masque : bascule A4 / A5, images téléchargées
     depuis le bucket "shared" et affichées via une URL locale (blob) */
  let maskPreviewUrls = [];
  function closeMaskPreview() {
    const ov = document.getElementById('maskPreview');
    if (ov) ov.classList.remove('open');
    maskPreviewUrls.forEach(u => URL.revokeObjectURL(u)); // libère la mémoire
    maskPreviewUrls = [];
  }
  function maskPreviewOverlay() {
    let ov = document.getElementById('maskPreview');
    if (ov) return ov;
    ov = document.createElement('div');
    ov.id = 'maskPreview';
    ov.innerHTML = `<div class="mp-box" role="dialog" aria-modal="true">
        <div class="mp-head">
          <span class="mp-title"></span>
          <button data-fmt="a4">A4</button>
          <button data-fmt="a5">A5</button>
          <button data-close aria-label="Fermer">✕</button>
        </div>
        <div class="mp-body"></div>
      </div>`;
    document.body.appendChild(ov);
    ov.addEventListener('click', e => { if (e.target === ov || e.target.closest('[data-close]')) closeMaskPreview(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && ov.classList.contains('open')) closeMaskPreview(); });
    return ov;
  }
  async function openMaskPreview(m) {
    closeMaskPreview();
    const ov = maskPreviewOverlay();
    const body = ov.querySelector('.mp-body');
    ov.querySelector('.mp-title').textContent = m.name;
    const cache = {}; // format -> URL blob déjà chargée
    const show = async fmt => {
      ov.querySelectorAll('[data-fmt]').forEach(b => b.classList.toggle('on', b.dataset.fmt === fmt));
      if (!m[fmt]) { body.innerHTML = '<div class="gempty">Pas de version ' + fmt.toUpperCase() + ' pour ce masque.</div>'; return; }
      if (!cache[fmt]) {
        body.innerHTML = '<div class="gempty">Chargement…</div>';
        const { data, error } = await sb.storage.from('shared').download(m[fmt]);
        if (error || !data) { body.innerHTML = '<div class="gempty">Image introuvable.</div>'; return; }
        cache[fmt] = URL.createObjectURL(data);
        maskPreviewUrls.push(cache[fmt]);
      }
      body.innerHTML = '';
      const img = document.createElement('img');
      img.alt = m.name + ' — ' + fmt.toUpperCase();
      img.src = cache[fmt];
      body.appendChild(img);
    };
    ov.querySelectorAll('[data-fmt]').forEach(b => {
      b.disabled = !m[b.dataset.fmt];
      b.onclick = () => show(b.dataset.fmt);
    });
    ov.classList.add('open');
    show('a4');
  }

  // 1re page d'un PDF → image JPEG (≈150 dpi A4) pour servir de fond
  async function pdfFirstPageToBlob(file, targetW) {
    if (!window.pdfjsLib) throw new Error('pdf.js indisponible');
    if (!pdfjsLib.GlobalWorkerOptions.workerSrc)
      pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
    const buf = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
    const page = await pdf.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: (targetW || 1240) / base.width });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    return await new Promise((res, rej) => canvas.toBlob(b => b ? res(b) : rej(new Error('rendu impossible')), 'image/jpeg', 0.92));
  }

  async function onAddMask() {
    const name = (el('maskName').value || '').trim();
    const fpdf = el('maskFilePdf').files[0];
    const fpdfA5 = el('maskFilePdfA5').files[0]; // optionnel : active le format A5 pour ce masque
    const msg = el('maskMsg');
    if (!name) { msg.className = 'gmsg err'; msg.textContent = 'Indiquez un nom.'; return; }
    if (!fpdf) { msg.className = 'gmsg err'; msg.textContent = 'Choisissez le PDF A4 du masque.'; return; }
    const btn = el('maskAdd'); btn.disabled = true; btn.textContent = 'Conversion…';
    try {
      const img = await pdfFirstPageToBlob(fpdf, 1240); // page 1 → fond A4
      const imgA5 = fpdfA5 ? await pdfFirstPageToBlob(fpdfA5, 1754) : null; // page 1 → fond A5 (planche A4 paysage, ≈150 dpi)
      btn.textContent = 'Publication…';
      const masks = await loadMaskManifest();
      let id = slugify(name);
      if (['bonplan', 'promo'].includes(id) || masks.some(m => m.id === id)) id += '-' + Date.now().toString(36).slice(-4);
      const p4 = `masks/${id}/a4.jpg`;
      const r = await sb.storage.from('shared').upload(p4, img, { upsert: true, contentType: 'image/jpeg' });
      if (r.error) throw r.error;
      let p5 = null;
      if (imgA5) {
        p5 = `masks/${id}/a5.jpg`;
        const r5 = await sb.storage.from('shared').upload(p5, imgA5, { upsert: true, contentType: 'image/jpeg' });
        if (r5.error) throw r5.error;
      }
      masks.push({ id, name, calage: 'promo', a4: p4, a5: p5, updated_at: new Date().toISOString(), updated_by: CURRENT.userId });
      await saveMaskManifest(masks);
      el('maskName').value = ''; el('maskFilePdf').value = ''; el('maskNamePdf').textContent = '';
      el('maskFilePdfA5').value = ''; el('maskNamePdfA5').textContent = '';
      msg.className = 'gmsg ok'; msg.textContent = `Masque « ${name} » publié pour tous les magasins${p5 ? ' (A4 + A5)' : ' (A4 seul)'} ✓`;
      refreshMasksList(masks);
      await loadCustomMasks(masks); // rafraîchit l'injection dans l'outil
    } catch (e) {
      msg.className = 'gmsg err'; msg.textContent = 'Échec : ' + (e.message || e);
    } finally { btn.disabled = false; btn.textContent = '＋ Publier le masque'; }
  }

  async function onDeleteMask(id, name) {
    if (!confirm(`Supprimer le masque « ${name} » pour tous les magasins ?`)) return;
    try {
      const masks = await loadMaskManifest();
      const m = masks.find(x => x.id === id);
      const keep = masks.filter(x => x.id !== id);
      await saveMaskManifest(keep);
      if (m) { try { await sb.storage.from('shared').remove([m.a4, m.a5].filter(Boolean)); } catch (e) {} }
      refreshMasksList(keep);
      await loadCustomMasks(keep);
      toast('Masque supprimé.');
    } catch (e) { toast('Échec de la suppression : ' + (e.message || e), true); }
  }

  // Client : télécharge les masques et les injecte dans l'outil Étiquettes
  async function loadCustomMasks(known) {
    const manifest = Array.isArray(known) ? known : await loadMaskManifest();
    const out = [];
    for (const m of manifest) {
      try {
        const a4 = m.a4 ? await sb.storage.from('shared').download(m.a4) : null;
        const a5 = m.a5 ? await sb.storage.from('shared').download(m.a5) : null;
        out.push({
          id: m.id, name: m.name, calage: m.calage || 'promo',
          a4: a4 && !a4.error && a4.data ? await blobToDataURL(a4.data) : null,
          a5: a5 && !a5.error && a5.data ? await blobToDataURL(a5.data) : null,
        });
      } catch (e) {}
    }
    customMasksData = out;
    document.querySelectorAll('.tool-frame').forEach(fr => { fr.__masksInj = false; });
    tryInjectMasks();
  }
  function injectMasksInto(frame) {
    if (!customMasksData || !frame || frame.__masksInj) return;
    let win; try { win = frame.contentWindow; } catch (e) { return; }
    if (!win || typeof win.applyCustomMasks !== 'function') return;
    try { win.applyCustomMasks(customMasksData); frame.__masksInj = true; } catch (e) {}
  }
  // les masques concernent les deux outils d'étiquettes : Plan Promo TV & PEM
  // (etiquette.html) ET Promo Perso (etiquette.html?plan=perso)
  const ETIQ_FRAMES = '.tool-frame[data-src^="etiquette.html"]';
  function tryInjectMasks() {
    document.querySelectorAll(ETIQ_FRAMES).forEach(frame => {
      injectMasksInto(frame);
      if (frame.__masksLis) return;                 // un seul écouteur par cadre
      frame.__masksLis = true;
      frame.addEventListener('load', () => { frame.__masksInj = false; injectMasksInto(frame); });
    });
  }

  /* ---------- Modale admin : comptes ---------- */
  /* Une seule modale, quatre sections : chaque entrée « Réglages » du menu de
     la console ouvre la sienne. Rien n'est rechargé inutilement — on ne rafraîchit que la
     section demandée. */
  const ADM_SECTIONS = {
    masks:   { titre: '🎭 Masques personnalisés',            charge: refreshMasksList },
    base:    { titre: '🔄 Base article NOSICA',              charge: refreshBaseStatus },
    comptes: { titre: '👥 Comptes utilisateurs',             charge: () => { syncStoreFields(); refreshAccounts(); } },
  };
  async function openAdmin(section) {
    if (!CURRENT || CURRENT.role !== 'admin') return;
    const cle = ADM_SECTIONS[section] ? section : 'comptes';
    const conf = ADM_SECTIONS[cle];
    el('admTitle').textContent = conf.titre;
    document.querySelectorAll('#adminModal [data-adm]').forEach(bloc => {
      bloc.style.display = bloc.dataset.adm === cle ? '' : 'none';
    });
    el('adminModal').classList.add('show');
    try { await conf.charge(); } catch (e) { /* la section reste ouverte */ }
  }
  // ouvertes depuis les cases de l'accueil administrateur (coque)
  window.openAdminSection = openAdmin;
  window.openStoresModal = () => openStores();

  /* ---------- Base NOSICA : mise à jour manuelle (admin) ----------
     La fonction Edge « trigger-base-update » lance le workflow GitHub
     update-base.yml (celui de la mise à jour de nuit) puis on suit la
     dernière exécution jusqu'à son terme. */
  async function baseFn(action) {
    const { data, error } = await sb.functions.invoke('trigger-base-update', { body: { action } });
    if (error) {
      let m = error.message || 'Erreur';
      try { const j = await error.context?.json?.(); if (j && j.error) m = j.error; } catch (x) {}
      throw new Error(m);
    }
    if (data && data.error) throw new Error(data.error);
    return data || {};
  }
  const RUN_LABEL = {
    queued: ['', '⏳ en file d’attente…'], in_progress: ['', '⚙️ en cours…'],
    success: ['ok', '✓ terminée avec succès'], failure: ['err', '✗ échec'],
    cancelled: ['err', 'annulée'], skipped: ['err', 'ignorée'],
  };
  function showRun(run) {
    const box = el('baseRun'), link = el('baseRunLink');
    if (!run) { box.className = 'gmsg'; box.textContent = 'Aucune exécution trouvée.'; link.hidden = true; return; }
    const key = run.status === 'completed' ? (run.conclusion || 'failure') : run.status;
    const [cls, txt] = RUN_LABEL[key] || ['', key];
    const qui = run.event === 'workflow_dispatch' ? 'manuelle' : 'automatique (nuit)';
    box.className = 'gmsg ' + cls;
    box.textContent = `${txt} — ${qui}, lancée le ${new Date(run.created_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}`;
    link.href = run.url; link.hidden = false;
  }
  const fmtLong = (v) => v ? new Date(v).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' }) : '?';
  /* État de la base : OK si la dernière mise à jour a lu la base Excel
     (éco-participations) ET le fichier JSON des produits (libellés + prix),
     et si elle date de moins de 48 h. */
  function baseHealth(remote) {
    const ok = (remote && remote.ok) || window.BASE_OK || null;
    const checked = (remote && remote.checked) || window.BASE_CHECKED;
    const fresh = checked && (Date.now() - new Date(checked).getTime()) < 48 * 36e5;
    const xlsx = !!(ok && ok.xlsx), json = !!(ok && ok.json);
    const pb = [];
    if (!xlsx) pb.push('base Excel non lue');
    if (!json) pb.push('produits (JSON) non lus');
    // dépliant : false = téléchargé mais illisible / indisponible (null = ancienne base sans cette source)
    const depliant = !!(ok && ok.depliant);
    if (ok && ok.depliant === false) pb.push('dépliant (JSON) non lu');
    if (!fresh) pb.push('mise à jour automatique en panne');
    return { ok: !pb.length, xlsx, json, depliant, pb };
  }
  window.gefecBaseHealth = baseHealth;
  function showBaseCurrent(remote) {
    const b = window.BASE_ECO;
    const n = b && b.info ? Object.keys(b.info).length : (b && b.data ? Object.keys(b.data).length : 0);
    const h = baseHealth(remote);
    const box = el('baseCurrent');
    box.className = 'gmsg ' + (h.ok ? 'ok' : 'err');
    box.textContent = b
      ? `${h.ok ? '✅ OK' : '⚠️ ' + h.pb.join(' · ')} — ${n.toLocaleString('fr-FR')} références · base Excel ${h.xlsx ? '✅' : '❌'} · produits JSON ${h.json ? '✅' : '❌'} · dépliant JSON ${h.depliant ? '✅' : '❌'}`
      : 'Base non chargée.';
  }
  async function refreshBaseStatus() {
    showBaseCurrent();
    el('baseMsg').className = 'gmsg'; el('baseMsg').textContent = '';
    try { const st = await baseFn('status'); showRun(st.run); showBaseCurrent(st.base); }
    catch (e) { el('baseRun').className = 'gmsg err'; el('baseRun').textContent = e.message; }
  }
  let basePolling = false;
  async function onBaseUpdate() {
    if (basePolling) return;
    const btn = el('baseUpdate'), msg = el('baseMsg');
    btn.disabled = true; basePolling = true;
    msg.className = 'gmsg'; msg.textContent = 'Lancement de la mise à jour…';
    try {
      // date des données avant la mise à jour : sert à dire si elle a apporté du nouveau
      let avant = window.BASE_ECO && window.BASE_ECO.updated;
      try { const st0 = await baseFn('status'); if (st0.base && st0.base.data_updated) avant = st0.base.data_updated; } catch (e) {}
      const { started_at } = await baseFn('run');
      const depuis = new Date(started_at).getTime() - 60e3;
      msg.textContent = 'Mise à jour lancée — suivi en cours (1 à 3 minutes)…';
      // suivi : toutes les 10 s, 8 minutes au plus
      for (let i = 0; i < 48; i++) {
        await new Promise(r => setTimeout(r, 10e3));
        let run = null, base = null;
        try { const st = await baseFn('status'); run = st.run; base = st.base; } catch (e) { continue; }
        if (!run || new Date(run.created_at).getTime() < depuis) continue;   // pas encore visible
        showRun(run);
        if (run.status !== 'completed') continue;
        if (run.conclusion === 'success') {
          showBaseCurrent(base);
          const apres = base && base.data_updated;
          if (apres && avant && new Date(apres).getTime() === new Date(avant).getTime()) {
            // le fichier source n'a pas bougé : rien de nouveau à publier
            msg.className = 'gmsg';
            msg.textContent = 'Mise à jour terminée — aucune nouvelle donnée en ligne.';
            toast('Base vérifiée : aucune nouvelle donnée');
          } else {
            msg.className = 'gmsg ok';
            msg.textContent = `Nouvelles données ✓ — rechargez la page dans 1 à 2 minutes (le temps de la publication) pour les utiliser.`;
            toast('Base NOSICA mise à jour ✓');
          }
        } else {
          msg.className = 'gmsg err';
          msg.textContent = 'La mise à jour a échoué — ouvrez le détail sur GitHub pour voir la cause (identifiants du site de la base article, fichier invalide…).';
        }
        return;
      }
      msg.textContent = 'Toujours en cours — rouvrez cette section dans quelques minutes pour voir le résultat.';
    } catch (e) {
      msg.className = 'gmsg err'; msg.textContent = 'Échec : ' + (e.message || e);
    } finally { btn.disabled = false; basePolling = false; }
  }

  async function callFn(body) {
    const { data, error } = await sb.functions.invoke('admin-create-user', { body });
    if (error) {
      let msg = error.message || 'Erreur';
      try { const ctx = await error.context?.json?.(); if (ctx && ctx.error) msg = ctx.error; } catch (e) {}
      throw new Error(msg);
    }
    if (data && data.error) throw new Error(data.error);
    return data;
  }
  function filterManagement(prefix) {
    const list = el(prefix + 'List');
    const query = el(prefix + 'Search').value.trim().toLocaleLowerCase('fr');
    const filter = el(prefix + 'Filter').value;
    const rows = [...list.querySelectorAll('[data-manage]')];
    let shown = 0;
    rows.forEach(row => {
      row.hidden = !((!query || row.dataset.search.toLocaleLowerCase('fr').includes(query)) && (!filter || row.dataset.manage.split(' ').includes(filter)));
      if (!row.hidden) shown++;
    });
    el(prefix + 'Count').textContent = rows.length ? shown + ' / ' + rows.length + ' affichés' : '';
    const empty = list.querySelector('[data-filter-empty]');
    if (empty) empty.hidden = shown > 0;
  }
  let accountsLoading = false, storesLoading = false, managementBusy = false;
  async function refreshAccounts() {
    if (!CURRENT || CURRENT.role !== 'admin' || accountsLoading) return;
    accountsLoading = true; el('naRefresh').disabled = true;
    const list = el('naList');
    list.innerHTML = '<div class="gempty">Chargement…</div>';
    el('naCount').textContent = '';
    try {
      const data = await callFn({ action: 'list' });
      const users = (data && data.users) || [];
      if (!users.length) { list.innerHTML = '<div class="gempty">Aucun compte pour le moment.</div>'; return; }
      list.innerHTML = users.map(u => `
        <div class="grow" data-manage="${esc(u.role)}" data-search="${esc([u.display_name,u.username,u.store_id].filter(Boolean).join(' '))}">
          <span class="tagrole">${esc(ROLE_LABEL[u.role] || u.role)}</span>
          <div class="gr-main"><b>${esc(u.display_name || u.username)}</b>
            <div class="gr-sub">${esc(u.username)}${u.store_id ? ' · magasin ' + esc(u.store_id) : ''}</div></div>
          <button data-reset="${esc(u.user_id)}">Mot de passe</button>
          ${u.role !== 'admin' && u.user_id !== CURRENT.userId ? `<button class="danger" data-del="${esc(u.user_id)}" data-name="${esc(u.username)}">Supprimer le compte</button>` : '<span class="tagrole">Protégé</span>'}
        </div>`).join('') + '<div class="gempty" data-filter-empty hidden>Aucun compte correspondant.</div>';
      filterManagement('na');
      list.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => onDeleteAccount(b.dataset.del, b.dataset.name, b)));
      list.querySelectorAll('[data-reset]').forEach(b => b.addEventListener('click', () => onResetPassword(b.dataset.reset)));
    } catch (e) {
      list.innerHTML = `<div class="gempty">Impossible de lister les comptes : ${esc(e.message)}<br><br>
        Si l'erreur mentionne la fonction, c'est que la fonction <b>admin-create-user</b> n'est pas encore déployée (voir supabase/SETUP.md, étape 4).</div>`;
    } finally { accountsLoading = false; el('naRefresh').disabled = false; }
  }
  async function onCreateAccount() {
    const msg = el('naMsg'), btn = el('naCreate');
    const role = el('naRole').value;
    const body = {
      action: 'create',
      username: (el('naUser').value || '').trim().toLowerCase(),
      password: el('naPass').value || '',
      role,
      display_name: (el('naName').value || '').trim() || null,
      store_id: role === 'store' ? (el('naStoreId').value || '').trim() : null,
      store_name: role === 'store' ? ((el('naName').value || '').trim() || (el('naStoreId').value || '').trim()) : null,
      region: role === 'store' ? ((el('naRegion').value || '').trim() || null) : null,
    };
    msg.className = 'gmsg'; msg.textContent = '';
    if (!body.username || !body.password) { msg.className = 'gmsg err'; msg.textContent = 'Identifiant et mot de passe requis.'; return; }
    if (role === 'store' && !body.store_id) { msg.className = 'gmsg err'; msg.textContent = 'Code magasin requis.'; return; }
    btn.disabled = true; btn.textContent = 'Création…';
    try {
      await callFn(body);
      msg.className = 'gmsg ok'; msg.textContent = `Compte « ${body.username} » créé ✓`;
      ['naUser', 'naPass', 'naName', 'naStoreId', 'naRegion'].forEach(id => el(id).value = '');
      await refreshAccounts();
      document.dispatchEvent(new CustomEvent('gefec:stores-changed'));
    } catch (e) {
      msg.className = 'gmsg err'; msg.textContent = 'Échec : ' + e.message;
    } finally {
      btn.disabled = false; btn.textContent = '＋ Créer le compte';
    }
  }
  async function onDeleteAccount(userId, username, btn) {
    if (!CURRENT || CURRENT.role !== 'admin' || managementBusy || userId === CURRENT.userId) return;
    if (prompt('Suppression définitive de l’accès « ' + username + ' ». Les fichiers du magasin restent en place. Saisissez son identifiant pour confirmer :') !== username) return;
    managementBusy = true; btn.disabled = true;
    const msg = el('naMsg');
    msg.className = 'gmsg'; msg.textContent = 'Suppression en cours…';
    try {
      await callFn({ action: 'delete_account_v2', user_id: userId, confirmation: username });
      msg.className = 'gmsg ok'; msg.textContent = 'Compte supprimé.';
      toast('Compte supprimé ✓');
    } catch (e) {
      msg.className = 'gmsg err'; msg.textContent = 'Suppression impossible : ' + e.message;
    } finally {
      managementBusy = false; btn.disabled = false;
      await refreshAccounts();
      document.dispatchEvent(new CustomEvent('gefec:stores-changed'));
    }
  }
  async function onResetPassword(userId) {
    const pass = prompt('Nouveau mot de passe pour ce compte :');
    if (!pass) return;
    try { await callFn({ action: 'reset_password', user_id: userId, password: pass }); toast('Mot de passe modifié ✓'); }
    catch (e) { toast('Échec : ' + e.message, true); }
  }

  /* ---------- Modale valorisations (admin + directeurs) ---------- */
  async function openStores() {
    if (!CURRENT || !['admin','director'].includes(CURRENT.role) || storesLoading) return;
    storesLoading = true; el('stRefresh').disabled = true; el('stCount').textContent = '';
    el('storesModal').classList.add('show');
    const list = el('stList');
    list.innerHTML = '<div class="gempty">Chargement…</div>';
    try {
      // 1) magasins (noms) + 2) métadonnées éventuelles
      const { data: stores, error: serr } = await sb.from('stores').select('id, name, region').order('id');
      if (serr) throw serr;
      const { data: metas, error: merr } = await sb.from('valorisations').select('store_id, ean_count, updated_at');
      if (merr) throw merr;
      const metaBy = Object.fromEntries((metas || []).map(m => [m.store_id,m]));
      const { data: profiles, error: perr } = await sb.from('profiles').select('store_id');
      if (perr) throw perr;
      const activeStores = new Set((profiles || []).map(p => p.store_id));
      // dernière connexion par magasin (si la migration last_seen est en place)
      let seenBy = {};
      try {
        const { data: profs } = await sb.from('profiles').select('store_id, last_seen');
        (profs || []).forEach(p => {
          if (!p.store_id || !p.last_seen) return;
          if (!seenBy[p.store_id] || new Date(p.last_seen) > new Date(seenBy[p.store_id])) seenBy[p.store_id] = p.last_seen;
        });
      } catch (e) {}
      if (!stores || !stores.length) { list.innerHTML = '<div class="gempty">Aucun magasin enregistré.</div>'; return; }
      // 3) vérité = fichiers réellement présents dans le Storage (par magasin)
      const rows = await Promise.all(stores.map(async s => {
        const { data: files, error } = await sb.storage.from('valorisations').list(String(s.id), { limit: 100, search: 'valorisation.pdf' });
        if (error) throw error;
        const file = (files || []).find(f => f.name === 'valorisation.pdf') || null;
        return { s, file, meta: metaBy[s.id] };
      }));
      // statut par magasin : à jour (<=10 j), en retard (>10 j), jamais déposée
      const enriched = rows.map(({ s, file, meta }) => {
        const has = !!file;
        const when = (meta && meta.updated_at) || (file && (file.updated_at || file.created_at));
        const dt = when ? new Date(when) : null;
        const ageDays = (has && dt && !isNaN(dt.getTime())) ? Math.floor((Date.now() - dt.getTime()) / 86400000) : null;
        const status = (has !== !!meta) || (has && ageDays == null) ? 'incomplete' : !has ? 'never' : ageDays > 20 ? 'late' : 'ok';
        const seen = seenBy[s.id] ? new Date(seenBy[s.id]) : null;
        return { s, has, meta, dt, ageDays, status, seen, orphan: !activeStores.has(s.id), fileUpdated: file && (file.updated_at || file.created_at) };
      });
      const nOk = enriched.filter(e => e.status === 'ok').length;
      const nLate = enriched.filter(e => e.status === 'late').length;
      const nNever = enriched.filter(e => e.status === 'never').length;
      const nActive = enriched.filter(e => e.seen && (Date.now() - e.seen.getTime()) / 86400000 <= 7).length;
      // tri : le plus urgent d'abord (jamais déposée, puis le plus ancien)
      enriched.sort((a, b) => (b.status === 'never' ? 1e9 : (b.ageDays || 0)) - (a.status === 'never' ? 1e9 : (a.ageDays || 0)));

      const summary = `<div class="stsum">
        <span class="pill ok">À jour<b>${nOk}</b></span>
        <span class="pill late">En retard<b>${nLate}</b></span>
        <span class="pill never">Sans valorisation<b>${nNever}</b></span>
        <span class="pill late">À nettoyer<b>${enriched.filter(e => e.status === 'incomplete').length}</b></span>
        <span class="pill">Sans compte<b>${enriched.filter(e => e.orphan).length}</b></span>
        <span class="pill">Actifs 7 j<b>${nActive}</b></span>
        <span class="pill">Total<b>${enriched.length}</b></span>
      </div>`;
      const rowsHtml = enriched.map(e => {
        const badge = e.status === 'ok' ? '<span class="stbadge ok">À jour</span>'
          : e.status === 'late' ? `<span class="stbadge late">En retard${e.ageDays != null ? ' · ' + e.ageDays + ' j' : ''}</span>`
          : e.status === 'incomplete' ? '<span class="stbadge late">À nettoyer</span>' : '<span class="stbadge never">Sans valorisation</span>';
        const sub = e.has
          ? `${e.meta && e.meta.ean_count != null ? e.meta.ean_count + ' EAN · ' : ''}maj ${e.dt ? e.dt.toLocaleDateString('fr-FR') : '?'}`
          : 'aucune valorisation déposée';
        const seenTxt = e.seen ? `connexion ${relAge(e.seen)}` : 'jamais connecté';
        return `<div class="grow" data-manage="${esc(e.status + (e.orphan ? ' orphan' : ''))}" data-search="${esc([e.s.name,e.s.id,e.s.region].filter(Boolean).join(' '))}">
          ${badge}
          <div class="gr-main"><b>${esc(e.s.name || e.s.id)}</b>
            <div class="gr-sub">${esc(e.s.id)}${e.s.region ? ' · ' + esc(e.s.region) : ''} — ${esc(sub)} · ${esc(seenTxt)}${e.orphan ? ' · Sans compte rattaché' : ''}</div></div>
          ${e.has ? `<button data-load="${esc(e.s.id)}">Charger dans les outils</button>
                     <button data-dl="${esc(e.s.id)}">Télécharger</button>` : ''}
          ${CURRENT.role === 'admin' && (e.has || e.meta) ? `<button class="danger" data-delete-valo="${esc(e.s.id)}">Supprimer la valorisation</button>` : ''}
        </div>`;
      }).join('');
      list.innerHTML = summary + rowsHtml + '<div class="gempty" data-filter-empty hidden>Aucun magasin correspondant.</div>';
      filterManagement('st');
      list.querySelectorAll('[data-delete-valo]').forEach(b => b.addEventListener('click', () => {
        const row = enriched.find(e => e.s.id === b.dataset.deleteValo);
        if (row) deleteStoreValo(row, b);
      }));
      list.querySelectorAll('[data-load]').forEach(b => b.addEventListener('click', async () => {
        await loadStoreValo(b.dataset.load, false); el('storesModal').classList.remove('show');
      }));
      list.querySelectorAll('[data-dl]').forEach(b => b.addEventListener('click', () => downloadStoreValo(b.dataset.dl)));
    } catch (e) {
      list.innerHTML = `<div class="gempty">Erreur : ${esc(e.message)}</div>`;
    } finally { storesLoading = false; el('stRefresh').disabled = false; }
  }
  async function deleteStoreValo(row, btn) {
    if (!CURRENT || CURRENT.role !== 'admin' || managementBusy) return;
    const id = row.s.id;
    if (!confirm('Supprimer définitivement la valorisation de « ' + (row.s.name || id) + ' » (' + id + ') ? Le compte restera actif ; le magasin devra déposer un nouveau fichier pour imprimer ses campagnes.')) return;
    managementBusy = true; btn.disabled = true;
    const msg = el('stMsg');
    msg.className = 'gmsg'; msg.textContent = 'Suppression en cours…';
    try {
      await callFn({ action: 'delete_valuation', store_id: id, expected_updated_at: row.meta?.updated_at ?? null, expected_file_updated_at: row.fileUpdated ?? null });
      msg.className = 'gmsg ok'; msg.textContent = 'Valorisation supprimée.';
      toast('Valorisation supprimée ✓');
      if (id === CURRENT.storeId) { MY_VALO = null; document.dispatchEvent(new CustomEvent('gefec:my-valo')); }
      if (loadedStoreValo === id) { location.reload(); return; }
    } catch (e) {
      msg.className = 'gmsg err'; msg.textContent = 'Suppression impossible : ' + e.message;
    } finally {
      managementBusy = false; btn.disabled = false;
      await openStores();
      document.dispatchEvent(new CustomEvent('gefec:stores-changed'));
    }
  }
  async function downloadStoreValo(storeId) {
    try {
      const { data, error } = await sb.storage.from('valorisations').download(valoPath(storeId));
      if (error || !data) throw error || new Error('introuvable');
      const url = URL.createObjectURL(data);
      const a = document.createElement('a'); a.href = url; a.download = `valorisation-${storeId}.pdf`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (e) { toast('Téléchargement impossible : ' + (e.message || e), true); }
  }

  // l'outil Étiquettes, chargé une seule fois, hors écran : contrôle de
  // lecture des plans avant publication (gefecInspect)
  let exportFrameP = null;
  function getExportFrame() {
    if (exportFrameP) return exportFrameP;
    exportFrameP = new Promise((res, rej) => {
      const fr = document.createElement('iframe');
      fr.id = 'gefecExportFrame';
      fr.title = "Générateur d'affiches";
      fr.setAttribute('aria-hidden', 'true');
      fr.addEventListener('load', () => res(fr));
      fr.addEventListener('error', () => rej(new Error("générateur d'affiches introuvable")));
      fr.src = 'etiquette.html?export=1';
      document.body.appendChild(fr);
      setTimeout(() => rej(new Error("le générateur d'affiches n'a pas démarré")), 90000);
    }).catch(e => { exportFrameP = null; throw e; });
    return exportFrameP;
  }

  /* ---------- Démarrage ---------- */
  async function init() {
    buildDom();
    if (!cfg.SUPABASE_URL || !cfg.SUPABASE_KEY || !window.supabase) {
      el('agErr').textContent = "Configuration Supabase manquante (app-config.js) ou bibliothèque non chargée.";
      el('agErr').classList.add('show');
      el('agSubmit').disabled = true;
      return;
    }
    sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_KEY);
    window.GEFEC_SB = sb; // utile pour debug
    // session existante ?
    try {
      const { data: { session } } = await sb.auth.getSession();
      if (session) { await onAuthed(); return; }
    } catch (e) {}
    showGate();
    setTimeout(() => { const u = el('agUser'); if (u) u.focus(); }, 80);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
