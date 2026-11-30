"""
Integration EAN -> Nosica
-------------------------
Outil autonome : on choisit un PDF (liste soldes BUT/Nosica), l'outil en extrait
tous les codes EAN, puis les saisit un par un dans l'ecran "Les regroupements
libres" de Nosica (application Citrix / wfica32) en simulant clavier + souris.

Mecanisme (valide le 16/06/2026) :
  clic bouton "+"  ->  taper l'EAN  ->  le clic "+" suivant valide la ligne ET
  ouvre la suivante. Entree/Tab ne valident pas. "-" supprime la ligne courante.

Onglet "Clic rapide -" : clique a haute vitesse sur le bouton "-" de Nosica
(et uniquement de Nosica : chaque clic est verifie, l'outil s'arrete des que
Nosica n'est plus au premier plan, que le bouton est masque ou que la souris
est bougee).

L'outil N'ENREGISTRE JAMAIS dans Nosica : l'utilisateur verifie puis clique
"Enregistrer" lui-meme.

Usage :
  - Double-clic sur l'exe (ou : py integration_ean.py)
  - CLI test extraction :  py integration_ean.py --extract "fichier.pdf"
  - Controle de build   :  py integration_ean.py --selftest
"""
import os
import re
import sys
import json
import time
import ctypes
import threading
from ctypes import wintypes

APP_TITLE = "Integration EAN -> Nosica"
CONFIG_NAME = "ean_config.json"

# ---------------------------------------------------------------------------
# Extraction des EAN du PDF
# ---------------------------------------------------------------------------
EAN_RE = re.compile(r"(?<!\d)\d{13}(?!\d)")

def extract_eans(pdf_path):
    """Retourne la liste ordonnee et dedupliquee des EAN-13 du PDF."""
    from pypdf import PdfReader
    reader = PdfReader(pdf_path)
    chunks = []
    for page in reader.pages:
        try:
            chunks.append(page.extract_text() or "")
        except Exception:
            chunks.append("")
    text = "\n".join(chunks)
    seen, out = set(), []
    for code in EAN_RE.findall(text):
        if code not in seen:
            seen.add(code)
            out.append(code)
    return out


# ---------------------------------------------------------------------------
# Windows : fenetres, souris, clavier
# ---------------------------------------------------------------------------
user32 = ctypes.WinDLL("user32", use_last_error=True)

MOUSEEVENTF_LEFTDOWN = 0x0002
MOUSEEVENTF_LEFTUP = 0x0004
KEYEVENTF_KEYUP = 0x0002
VK_ESCAPE = 0x1B
VK_F2 = 0x71
VK_F3 = 0x72
SW_RESTORE = 9
GA_ROOT = 2

class RECT(ctypes.Structure):
    _fields_ = [("left", wintypes.LONG), ("top", wintypes.LONG),
                ("right", wintypes.LONG), ("bottom", wintypes.LONG)]

kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
PROCESS_QUERY_LIMITED_INFORMATION = 0x1000

# Signatures explicites pour les appels du clic rapide (HWND 64 bits, POINT par valeur)
user32.WindowFromPoint.argtypes = [wintypes.POINT]
user32.WindowFromPoint.restype = wintypes.HWND
user32.GetAncestor.argtypes = [wintypes.HWND, wintypes.UINT]
user32.GetAncestor.restype = wintypes.HWND

def _process_name(pid):
    """Nom de l'executable (ex. 'wfica32.exe') d'un PID, ou '' si inaccessible."""
    h = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid)
    if not h:
        return ""
    try:
        size = wintypes.DWORD(260)
        buf = ctypes.create_unicode_buffer(size.value)
        if kernel32.QueryFullProcessImageNameW(h, 0, buf, ctypes.byref(size)):
            return os.path.basename(buf.value)
        return ""
    finally:
        kernel32.CloseHandle(h)

def find_nosica_hwnd():
    """Trouve la fenetre de Nosica.
    Priorite a la fenetre appartenant au process Citrix 'wfica32.exe'
    (le titre seul n'est pas fiable : d'autres fenetres peuvent contenir 'Nosica')."""
    found = {"hwnd": 0, "title": ""}
    cands = []
    EnumProc = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

    def cb(hwnd, lparam):
        if not user32.IsWindowVisible(hwnd):
            return True
        length = user32.GetWindowTextLengthW(hwnd)
        if length <= 0:
            return True
        buf = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, buf, length + 1)
        title = buf.value
        pid = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        name = _process_name(pid.value).lower()
        if name == "wfica32.exe":
            found["hwnd"] = hwnd
            found["title"] = title
            return False
        if "Nosica" in title:
            cands.append((hwnd, title))
        return True

    user32.EnumWindows(EnumProc(cb), 0)
    if found["hwnd"]:
        return found["hwnd"], found["title"]
    for hwnd, title in cands:
        if title.strip().startswith("Nosica"):
            return hwnd, title
    return 0, ""

def window_rect(hwnd):
    r = RECT()
    user32.GetWindowRect(hwnd, ctypes.byref(r))
    return r

def focus_nosica(hwnd):
    """Rend la fenetre Nosica active de facon robuste.
    Citrix n'accepte les entrees simulees que si sa fenetre est reellement
    active. On utilise AttachThreadInput pour contourner le verrou de
    premier-plan de Windows. On ne de-maximise jamais (restore seulement si
    minimisee) pour ne pas deplacer les boutons."""
    if user32.IsIconic(hwnd):
        user32.ShowWindow(hwnd, SW_RESTORE)
    fg = user32.GetForegroundWindow()
    if fg != hwnd:
        ft = user32.GetWindowThreadProcessId(fg, None)
        mt = kernel32.GetCurrentThreadId()
        user32.AttachThreadInput(mt, ft, True)
        user32.BringWindowToTop(hwnd)
        user32.SetForegroundWindow(hwnd)
        user32.AttachThreadInput(mt, ft, False)
    time.sleep(0.25)

def click_at(x, y, after=0.65, pre=0.1):
    user32.SetCursorPos(int(x), int(y))
    if pre:
        time.sleep(pre)
    user32.mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0)
    user32.mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, 0)
    if after:
        time.sleep(after)

VK_SHIFT = 0x10

def type_digits(digits, per_char=0.03):
    """Tape une chaine de chiffres via injection clavier, en respectant la
    disposition du clavier (AZERTY/QWERTY...). VkKeyScan donne la touche + l'etat
    Maj necessaires pour produire reellement le caractere (comme le fait SendKeys)."""
    for ch in digits:
        if ch < "0" or ch > "9":
            continue
        res = user32.VkKeyScanW(ord(ch))
        if res == -1:
            continue
        vk = res & 0xFF
        need_shift = (res >> 8) & 1
        if need_shift:
            user32.keybd_event(VK_SHIFT, 0, 0, 0)
        user32.keybd_event(vk, 0, 0, 0)
        user32.keybd_event(vk, 0, KEYEVENTF_KEYUP, 0)
        if need_shift:
            user32.keybd_event(VK_SHIFT, 0, KEYEVENTF_KEYUP, 0)
        time.sleep(per_char)

def esc_pressed():
    return (user32.GetAsyncKeyState(VK_ESCAPE) & 0x8000) != 0

def cursor_pos():
    pt = wintypes.POINT()
    user32.GetCursorPos(ctypes.byref(pt))
    return pt.x, pt.y

def root_window_at(x, y):
    """Fenetre principale (racine) situee sous le point (x, y) de l'ecran."""
    h = user32.WindowFromPoint(wintypes.POINT(int(x), int(y)))
    if not h:
        return 0
    return int(user32.GetAncestor(h, GA_ROOT) or 0)


# ---------------------------------------------------------------------------
# Configuration (calibrage des boutons, a cote de l'exe)
# ---------------------------------------------------------------------------
def base_dir():
    if getattr(sys, "frozen", False):
        return os.path.dirname(sys.executable)
    return os.path.dirname(os.path.abspath(__file__))

def config_path():
    return os.path.join(base_dir(), CONFIG_NAME)

def load_config():
    try:
        with open(config_path(), "r", encoding="utf-8-sig") as f:
            return json.load(f)
    except Exception:
        return {}

def save_config(cfg):
    try:
        with open(config_path(), "w", encoding="utf-8") as f:
            json.dump(cfg, f, indent=2)
    except Exception:
        pass


# Temporisations de l'integration (secondes)
SPEEDS = {
    "Prudent": dict(pre=0.12, after_click=0.9, per_char=0.05, after_type=0.55),
    "Normal":  dict(pre=0.10, after_click=0.65, per_char=0.03, after_type=0.4),
    "Rapide":  dict(pre=0.06, after_click=0.45, per_char=0.02, after_type=0.25),
    "Maximum": dict(pre=0.02, after_click=0.22, per_char=0.0, after_type=0.08),
}

# Pause entre deux clics du "Clic rapide -" (secondes)
FAST_SPEEDS = {
    "Rapide (~8 clics/s)": 0.12,
    "Tres rapide (~15 clics/s)": 0.06,
    "Maximum (~30 clics/s)": 0.03,
    "Extreme (sans pause)": 0.0,
}


# ---------------------------------------------------------------------------
# Interface
# ---------------------------------------------------------------------------
def run_gui(selftest=False):
    import tkinter as tk
    from tkinter import ttk, filedialog, messagebox

    root = tk.Tk()
    root.title(APP_TITLE)
    root.geometry("560x680")
    root.resizable(False, False)

    state = {"pdf": None, "eans": [], "running": False, "abort": False}
    cfg = load_config()

    # En-tete
    tk.Label(root, text=APP_TITLE, font=("Segoe UI", 14, "bold")).pack(pady=(12, 2))
    tk.Label(root, text='Nosica doit etre ouvert sur l\'ecran "Les regroupements libres".',
             fg="#555").pack()

    nb = ttk.Notebook(root)
    nb.pack(fill="both", expand=True, padx=8, pady=(8, 0))
    tab1 = tk.Frame(nb)
    tab2 = tk.Frame(nb)
    nb.add(tab1, text="  Integration EAN  ")
    nb.add(tab2, text="  Clic rapide -  ")

    # ======================= Onglet 1 : Integration EAN =======================
    # --- 1. PDF
    f1 = tk.LabelFrame(tab1, text=" 1. Fichier PDF ", padx=10, pady=8)
    f1.pack(fill="x", padx=6, pady=(8, 6))
    lbl_pdf = tk.Label(f1, text="Aucun fichier choisi", anchor="w", fg="#333")
    lbl_pdf.pack(fill="x", side="left", expand=True)

    def choose_pdf():
        path = filedialog.askopenfilename(
            title="Choisir le PDF", filetypes=[("PDF", "*.pdf"), ("Tous", "*.*")])
        if not path:
            return
        try:
            eans = extract_eans(path)
        except Exception as e:
            messagebox.showerror(APP_TITLE, "Erreur de lecture du PDF :\n%s" % e)
            return
        state["pdf"] = path
        state["eans"] = eans
        lbl_pdf.config(text=os.path.basename(path))
        lbl_count.config(text="%d code(s) EAN detecte(s)" % len(eans))
        listbox.delete(0, tk.END)
        for c in eans:
            listbox.insert(tk.END, c)
        update_buttons()

    tk.Button(f1, text="Choisir le PDF...", command=choose_pdf).pack(side="right")

    lbl_count = tk.Label(tab1, text="0 code(s) EAN detecte(s)", font=("Segoe UI", 10, "bold"))
    lbl_count.pack()

    # Apercu des codes
    fprev = tk.Frame(tab1)
    fprev.pack(fill="both", expand=True, padx=6, pady=6)
    sb = tk.Scrollbar(fprev)
    sb.pack(side="right", fill="y")
    listbox = tk.Listbox(fprev, height=8, yscrollcommand=sb.set, font=("Consolas", 10))
    listbox.pack(side="left", fill="both", expand=True)
    sb.config(command=listbox.yview)

    # --- 2. Options
    f2 = tk.LabelFrame(tab1, text=" 2. Options ", padx=10, pady=8)
    f2.pack(fill="x", padx=6, pady=6)

    tk.Label(f2, text="Vitesse :").grid(row=0, column=0, sticky="w")
    speed_var = tk.StringVar(value="Normal")
    ttk.Combobox(f2, textvariable=speed_var, values=list(SPEEDS.keys()),
                 width=10, state="readonly").grid(row=0, column=1, sticky="w", padx=6)

    remove_trailing = tk.BooleanVar(value=True)
    tk.Checkbutton(f2, text="Supprimer la ligne vide finale",
                   variable=remove_trailing).grid(row=0, column=2, sticky="w", padx=12)

    tk.Label(f2, text="Limiter (test) :").grid(row=1, column=0, sticky="w", pady=(6, 0))
    limit_var = tk.StringVar(value="0")
    tk.Spinbox(f2, from_=0, to=99999, textvariable=limit_var, width=8).grid(
        row=1, column=1, sticky="w", padx=6, pady=(6, 0))
    tk.Label(f2, text="premiers codes  (0 = tous)", fg="#555").grid(
        row=1, column=2, sticky="w", pady=(6, 0))

    lbl_calib = tk.Label(f2, text="", fg="#333")
    lbl_calib.grid(row=2, column=0, columnspan=3, sticky="w", pady=(6, 0))

    def refresh_calib_label():
        if "plus_dx" in cfg and "minus_dx" in cfg:
            lbl_calib.config(text="Boutons calibres : OK", fg="#1a7f37")
        else:
            lbl_calib.config(text='Boutons NON calibres : cliquez "Calibrer".', fg="#b3261e")
        if "minus_dx" in cfg:
            lbl_fcalib.config(text='Bouton "-" calibre : OK', fg="#1a7f37")
        else:
            lbl_fcalib.config(text='Bouton "-" NON calibre : cliquez "Calibrer le bouton -".',
                              fg="#b3261e")

    def calibrate():
        hwnd, title = find_nosica_hwnd()
        if not hwnd:
            messagebox.showerror(APP_TITLE, "Fenetre Nosica introuvable. Ouvrez Nosica d'abord.")
            return
        messagebox.showinfo(
            APP_TITLE,
            'Calibrage en 2 etapes :\n\n'
            '1) Place la souris SUR le bouton "+" de Nosica, puis appuie sur F2.\n'
            '2) Place la souris SUR le bouton "-", puis appuie sur F3.\n\n'
            '(Echap pour annuler)')
        # Positions enregistrees RELATIVEMENT au coin de la fenetre Nosica
        captured = {}

        def worker():
            while True:
                if esc_pressed():
                    return
                if user32.GetAsyncKeyState(VK_F2) & 0x8000 and "plus" not in captured:
                    r = window_rect(hwnd); x, y = cursor_pos()
                    captured["plus"] = (x - r.left, y - r.top)
                    root.after(0, lambda: lbl_calib.config(
                        text="Bouton + capture. Maintenant le - puis F3.", fg="#555"))
                    time.sleep(0.4)
                if user32.GetAsyncKeyState(VK_F3) & 0x8000 and "minus" not in captured:
                    r = window_rect(hwnd); x, y = cursor_pos()
                    captured["minus"] = (x - r.left, y - r.top)
                if "plus" in captured and "minus" in captured:
                    cfg["plus_dx"], cfg["plus_dy"] = captured["plus"]
                    cfg["minus_dx"], cfg["minus_dy"] = captured["minus"]
                    save_config(cfg)
                    root.after(0, refresh_calib_label)
                    root.after(0, update_buttons)
                    return
                time.sleep(0.03)

        threading.Thread(target=worker, daemon=True).start()

    tk.Button(f2, text="Calibrer les boutons +/-", command=calibrate).grid(
        row=3, column=0, columnspan=2, sticky="w", pady=(8, 0))

    # --- 3. Integration
    f3 = tk.LabelFrame(tab1, text=" 3. Integration ", padx=10, pady=8)
    f3.pack(fill="x", padx=6, pady=6)

    progress = ttk.Progressbar(f3, length=420, mode="determinate")
    progress.pack(pady=(2, 4))
    lbl_status = tk.Label(f3, text="Pret.", fg="#333")
    lbl_status.pack()

    btns = tk.Frame(f3)
    btns.pack(pady=6)
    btn_go = tk.Button(btns, text="Integrer les EAN", font=("Segoe UI", 11, "bold"),
                       bg="#1a7f37", fg="white", width=18)
    btn_go.pack(side="left", padx=6)
    btn_stop = tk.Button(btns, text="STOP", width=8, state="disabled")
    btn_stop.pack(side="left", padx=6)

    tk.Label(tab1, text='N\'enregistre pas : verifie la liste puis clique "Enregistrer" dans Nosica.',
             fg="#b3261e", wraplength=520).pack(pady=(4, 8))

    # ======================= Onglet 2 : Clic rapide "-" =======================
    tk.Label(tab2, text='Clique a haute vitesse sur le bouton "-" de Nosica\n'
                        '(chaque clic supprime la ligne courante du regroupement).',
             font=("Segoe UI", 10, "bold"), justify="center").pack(pady=(12, 4))
    tk.Label(tab2, text="Les clics partent UNIQUEMENT sur Nosica : l'outil s'arrete tout seul si\n"
                        "Nosica n'est plus au premier plan, si une autre fenetre recouvre le bouton\n"
                        "ou si tu bouges la souris.",
             fg="#555", justify="center").pack(pady=(0, 6))

    g1 = tk.LabelFrame(tab2, text=" 1. Bouton - ", padx=10, pady=8)
    g1.pack(fill="x", padx=6, pady=6)
    lbl_fcalib = tk.Label(g1, text="", fg="#333")
    lbl_fcalib.pack(anchor="w")

    def calibrate_minus():
        hwnd, title = find_nosica_hwnd()
        if not hwnd:
            messagebox.showerror(APP_TITLE, "Fenetre Nosica introuvable. Ouvrez Nosica d'abord.")
            return
        messagebox.showinfo(
            APP_TITLE,
            'Place la souris SUR le bouton "-" de Nosica, puis appuie sur F3.\n\n'
            '(Echap pour annuler)')

        def worker():
            while True:
                if esc_pressed():
                    return
                if user32.GetAsyncKeyState(VK_F3) & 0x8000:
                    r = window_rect(hwnd); x, y = cursor_pos()
                    cfg["minus_dx"], cfg["minus_dy"] = x - r.left, y - r.top
                    save_config(cfg)
                    root.after(0, refresh_calib_label)
                    root.after(0, update_buttons)
                    return
                time.sleep(0.03)

        threading.Thread(target=worker, daemon=True).start()

    tk.Button(g1, text="Calibrer le bouton -", command=calibrate_minus).pack(anchor="w", pady=(6, 0))

    g2 = tk.LabelFrame(tab2, text=" 2. Options ", padx=10, pady=8)
    g2.pack(fill="x", padx=6, pady=6)
    tk.Label(g2, text="Vitesse :").grid(row=0, column=0, sticky="w")
    fspeed_var = tk.StringVar(value="Tres rapide (~15 clics/s)")
    ttk.Combobox(g2, textvariable=fspeed_var, values=list(FAST_SPEEDS.keys()),
                 width=26, state="readonly").grid(row=0, column=1, sticky="w", padx=6)
    tk.Label(g2, text="Nombre de clics :").grid(row=1, column=0, sticky="w", pady=(6, 0))
    fcount_var = tk.StringVar(value="0")
    tk.Spinbox(g2, from_=0, to=99999, textvariable=fcount_var, width=8).grid(
        row=1, column=1, sticky="w", padx=6, pady=(6, 0))
    tk.Label(g2, text="0 = sans limite (jusqu'a STOP ou Echap)", fg="#555").grid(
        row=2, column=0, columnspan=2, sticky="w", pady=(4, 0))

    g3 = tk.LabelFrame(tab2, text=" 3. Clics ", padx=10, pady=8)
    g3.pack(fill="x", padx=6, pady=6)
    lbl_fcount = tk.Label(g3, text="0 clic", font=("Segoe UI", 16, "bold"))
    lbl_fcount.pack()
    lbl_fstatus = tk.Label(g3, text="Pret.", fg="#333", wraplength=500)
    lbl_fstatus.pack()
    fbtns = tk.Frame(g3)
    fbtns.pack(pady=6)
    btn_fgo = tk.Button(fbtns, text="Lancer les clics", font=("Segoe UI", 11, "bold"),
                        bg="#b3261e", fg="white", width=18)
    btn_fgo.pack(side="left", padx=6)
    btn_fstop = tk.Button(fbtns, text="STOP", width=8, state="disabled")
    btn_fstop.pack(side="left", padx=6)

    tk.Label(tab2, text='N\'enregistre pas : verifie la liste puis clique "Enregistrer" dans Nosica.',
             fg="#b3261e", wraplength=520).pack(pady=(4, 8))

    # ============================ Etats communs ============================
    def update_buttons():
        ok = (not state["running"]) and bool(state["eans"]) and "plus_dx" in cfg
        btn_go.config(state="normal" if ok else "disabled")
        fok = (not state["running"]) and "minus_dx" in cfg
        btn_fgo.config(state="normal" if fok else "disabled")

    def set_running(on):
        state["running"] = on
        btn_stop.config(state="normal" if on else "disabled")
        btn_fstop.config(state="normal" if on else "disabled")
        update_buttons()

    def do_stop():
        state["abort"] = True
        lbl_status.config(text="Arret demande...")
        lbl_fstatus.config(text="Arret demande...")

    btn_stop.config(command=do_stop)
    btn_fstop.config(command=do_stop)

    # --------------------------- Integration ---------------------------
    def integrate_worker():
        eans = state["eans"]
        try:
            lim = int(limit_var.get())
        except ValueError:
            lim = 0
        if lim > 0:
            eans = eans[:lim]
        sp = SPEEDS[speed_var.get()]
        hwnd, title = find_nosica_hwnd()
        if not hwnd:
            root.after(0, lambda: messagebox.showerror(APP_TITLE, "Fenetre Nosica introuvable."))
            root.after(0, lambda: set_running(False))
            return
        total = len(eans)
        done = 0
        pre = sp.get("pre", 0.1)
        focus_nosica(hwnd)
        r = window_rect(hwnd)
        for i, ean in enumerate(eans, 1):
            if state["abort"] or esc_pressed():
                state["abort"] = True
                break
            # Citrix : on reprend le focus si l'utilisateur l'a perdu
            if user32.GetForegroundWindow() != hwnd:
                focus_nosica(hwnd)
                r = window_rect(hwnd)
            click_at(r.left + cfg["plus_dx"], r.top + cfg["plus_dy"],
                     after=sp["after_click"], pre=pre)
            type_digits(ean, per_char=sp["per_char"])
            if sp["after_type"]:
                time.sleep(sp["after_type"])
            done = i
            root.after(0, lambda i=i, ean=ean: (
                progress.config(value=i),
                lbl_status.config(text="%d / %d  (%s)" % (i, total, ean))))

        # Dernier "+" pour valider la derniere ligne, puis "-" pour retirer la ligne vide
        if done > 0 and not state["abort"]:
            if user32.GetForegroundWindow() != hwnd:
                focus_nosica(hwnd)
                r = window_rect(hwnd)
            click_at(r.left + cfg["plus_dx"], r.top + cfg["plus_dy"],
                     after=sp["after_click"], pre=pre)
            if remove_trailing.get():
                click_at(r.left + cfg["minus_dx"], r.top + cfg["minus_dy"],
                         after=sp["after_click"], pre=pre)

        shot = None
        try:
            shot = save_screenshot()
        except Exception:
            pass

        def finish():
            set_running(False)
            msg = "Termine : %d code(s) saisi(s)." % done
            if state["abort"]:
                msg = "Arrete : %d code(s) saisi(s)." % done
            if shot:
                msg += "\n\nCapture de controle :\n%s" % shot
            msg += '\n\nVerifie la liste puis clique "Enregistrer" dans Nosica.'
            lbl_status.config(text="Termine : %d / %d" % (done, total))
            messagebox.showinfo(APP_TITLE, msg)

        root.after(0, finish)

    def do_go():
        if not state["eans"]:
            return
        if "plus_dx" not in cfg:
            messagebox.showwarning(APP_TITLE, "Calibre d'abord les boutons +/-.")
            return
        try:
            lim = int(limit_var.get())
        except ValueError:
            lim = 0
        n = len(state["eans"])
        if lim > 0:
            n = min(n, lim)
        if not messagebox.askyesno(
                APP_TITLE,
                "Integrer %d code(s) dans le regroupement ouvert ?\n\n"
                "Ne touche plus a la souris/clavier pendant l'operation.\n"
                "Echap ou STOP pour interrompre." % n):
            return
        state["abort"] = False
        progress.config(maximum=n, value=0)
        set_running(True)
        lbl_status.config(text="Demarrage...")
        threading.Thread(target=integrate_worker, daemon=True).start()

    btn_go.config(command=do_go)

    # --------------------------- Clic rapide "-" ---------------------------
    def fast_worker(target, delay):
        hwnd, title = find_nosica_hwnd()
        if not hwnd:
            root.after(0, lambda: messagebox.showerror(APP_TITLE, "Fenetre Nosica introuvable."))
            root.after(0, lambda: set_running(False))
            return
        hwnd = int(hwnd)
        focus_nosica(hwnd)
        n = 0
        reason = ""
        last = None          # derniere position imposee par l'outil
        last_ui = 0.0
        while target == 0 or n < target:
            if state["abort"] or esc_pressed():
                reason = "Arrete (STOP / Echap)."
                break
            # 1) Nosica doit rester la fenetre active
            if int(user32.GetForegroundWindow() or 0) != hwnd:
                reason = "Arrete : Nosica n'est plus au premier plan."
                break
            # 2) La souris ne doit pas avoir ete bougee par l'utilisateur
            if last is not None and cursor_pos() != last:
                reason = "Arrete : la souris a ete bougee."
                break
            # 3) Position du bouton "-" (suit la fenetre si elle est deplacee)
            r = window_rect(hwnd)
            x, y = r.left + cfg["minus_dx"], r.top + cfg["minus_dy"]
            if (x, y) != last:
                user32.SetCursorPos(int(x), int(y))
                last = (int(x), int(y))
            # 4) Le point vise doit appartenir a Nosica (pas a une autre fenetre)
            if root_window_at(x, y) != hwnd:
                reason = 'Arrete : le bouton "-" n\'est pas visible sur Nosica.'
                break
            user32.mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, 0)
            user32.mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, 0)
            n += 1
            # Rafraichissement de l'affichage limite (~20 fois/s) pour ne pas ralentir
            now = time.time()
            if now - last_ui > 0.05:
                last_ui = now
                root.after(0, lambda n=n: lbl_fcount.config(
                    text="%d clic%s" % (n, "s" if n > 1 else "")))
            if delay:
                time.sleep(delay)
            else:
                time.sleep(0)   # laisse respirer l'interface
        if not reason:
            reason = "Termine."

        def finish():
            set_running(False)
            lbl_fcount.config(text="%d clic%s" % (n, "s" if n > 1 else ""))
            lbl_fstatus.config(text="%s  %d clic(s) sur le bouton -." % (reason, n))

        root.after(0, finish)

    def do_fast():
        if "minus_dx" not in cfg:
            messagebox.showwarning(APP_TITLE, 'Calibre d\'abord le bouton "-".')
            return
        try:
            target = max(0, int(fcount_var.get()))
        except ValueError:
            target = 0
        delay = FAST_SPEEDS.get(fspeed_var.get(), 0.06)
        what = ("%d clic(s)" % target) if target else "des clics en continu"
        if not messagebox.askyesno(
                APP_TITLE,
                'Lancer %s sur le bouton "-" de Nosica ?\n\n'
                "Chaque clic supprime une ligne du regroupement.\n"
                "Ne touche plus a la souris pendant l'operation.\n"
                "Echap ou STOP pour interrompre." % what):
            return
        state["abort"] = False
        lbl_fcount.config(text="0 clic")
        lbl_fstatus.config(text="En cours... (Echap pour arreter)")
        set_running(True)
        threading.Thread(target=fast_worker, args=(target, delay), daemon=True).start()

    btn_fgo.config(command=do_fast)

    refresh_calib_label()
    update_buttons()
    if selftest:
        # Controle de build : l'interface se construit, puis se ferme seule
        print("selftest: fenetre Nosica =", find_nosica_hwnd()[0], "| racine(10,10) =", root_window_at(10, 10))
        root.after(1500, root.destroy)
    root.mainloop()


def save_screenshot():
    """Capture l'ecran principal (sans dependance externe) via GDI."""
    import ctypes
    from ctypes import wintypes
    user32.SetProcessDPIAware()
    SM_CXSCREEN, SM_CYSCREEN = 0, 1
    w = user32.GetSystemMetrics(SM_CXSCREEN)
    h = user32.GetSystemMetrics(SM_CYSCREEN)
    gdi32 = ctypes.WinDLL("gdi32")
    hdc = user32.GetDC(0)
    mdc = gdi32.CreateCompatibleDC(hdc)
    bmp = gdi32.CreateCompatibleBitmap(hdc, w, h)
    gdi32.SelectObject(mdc, bmp)
    SRCCOPY = 0x00CC0020
    gdi32.BitBlt(mdc, 0, 0, w, h, hdc, 0, 0, SRCCOPY)

    class BITMAPINFOHEADER(ctypes.Structure):
        _fields_ = [("biSize", wintypes.DWORD), ("biWidth", wintypes.LONG),
                    ("biHeight", wintypes.LONG), ("biPlanes", wintypes.WORD),
                    ("biBitCount", wintypes.WORD), ("biCompression", wintypes.DWORD),
                    ("biSizeImage", wintypes.DWORD), ("biXPelsPerMeter", wintypes.LONG),
                    ("biYPelsPerMeter", wintypes.LONG), ("biClrUsed", wintypes.DWORD),
                    ("biClrImportant", wintypes.DWORD)]

    bih = BITMAPINFOHEADER()
    bih.biSize = ctypes.sizeof(BITMAPINFOHEADER)
    bih.biWidth = w; bih.biHeight = -h; bih.biPlanes = 1
    bih.biBitCount = 24; bih.biCompression = 0
    row = (w * 3 + 3) & -4
    buf = ctypes.create_string_buffer(row * h)
    gdi32.GetDIBits(mdc, bmp, 0, h, buf, ctypes.byref(bih), 0)

    path = os.path.join(base_dir(), "_resultat_%s.bmp" % time.strftime("%Y%m%d_%H%M%S"))
    img = buf.raw
    filesize = 54 + len(img)
    with open(path, "wb") as f:
        f.write(b"BM")
        f.write(filesize.to_bytes(4, "little"))
        f.write((0).to_bytes(4, "little"))
        f.write((54).to_bytes(4, "little"))
        f.write(bytes(bih))
        f.write(img)
    gdi32.DeleteObject(bmp); gdi32.DeleteDC(mdc); user32.ReleaseDC(0, hdc)
    return path


def main():
    if len(sys.argv) >= 3 and sys.argv[1] == "--extract":
        eans = extract_eans(sys.argv[2])
        print("%d codes" % len(eans))
        for c in eans:
            print(c)
        return
    run_gui(selftest="--selftest" in sys.argv)


if __name__ == "__main__":
    main()
