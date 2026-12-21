#!/usr/bin/env python3
# python3 -I scripts/menagerie/sounds.py <cache dir>
# fetches the cc0 recordings listed here, bakes them into the ogg banks and writes audio-bank-index.ts and the credits; needs numpy and ffmpeg
import os, subprocess, sys, urllib.parse, urllib.request
import numpy as np

SR = 48000
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '../../src/menagerie/sounds')
CACHE = os.path.abspath(sys.argv[1])
REPO = {
    'vcsl': 'https://raw.githubusercontent.com/sgossner/VCSL/c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e/',
    'vsco': 'https://raw.githubusercontent.com/sgossner/VSCO-2-CE/440300901dfe9275fd84e0b7763af1f8443ae62e/',
}
BALAFON = 'vcsl:Idiophones/Struck Idiophones/Balafon/Soft Mallet/EthnicXylo_softM_'
MARIMBA = 'vcsl:Idiophones/Struck Idiophones/Marimba/Marimba_hit_Outrigger_'
HARP = 'vcsl:Chordophones/Composite Chordophones/Folk Harp/EWHarp_Normal_'
CHIME = 'vcsl:Idiophones/Struck Idiophones/Hand Chimes/sus_'
VIBES = 'vcsl:Idiophones/Struck Idiophones/Vibraphone/Soft Mallets/Vibes_soft_'
GLOCK = 'vcsl:Idiophones/Struck Idiophones/Glockenspiel/glock_soft_'
GLASS = 'vcsl:Idiophones/Friction Idiophones/Wine Glasses/Sustains/'
OCARINA = 'vcsl:Aerophones/Edge-blown Aerophones/Ocarina, '
RECORDER = 'vcsl:Aerophones/Edge-blown Aerophones/Baroque Alto Recorder/Staccato/AltRecorder_Stac_'
WOODBLOCK = 'vcsl:Idiophones/Struck Idiophones/Woodblock/'
RATCHET = 'vcsl:Idiophones/Struck Idiophones/Ratchet/'
FRAME = 'vcsl:Membranophones/Struck Membranophones/Frame Drum/'
BONGO = 'vcsl:Membranophones/Struck Membranophones/Bongos/'
OCEAN = 'vcsl:Membranophones/Other Membranophones/Ocean Drum/'
HORN = 'vsco:Brass/F Horn/sus/MOHorn_sus_'
VIOLINS = 'vsco:Strings/Violin Section/susVib/VlnEns_susVib_'
BASSOON = 'vsco:Woodwinds/Bassoon/stac/PSBassoon_'
MISC = 'vsco:Miscellania Raw/Misc 1/'
GLISS = 'vsco:Miscellania Raw/Misc 2/glock_glisses/glock_fx_'
WOODS = 'vsco:VSCO 1 Percussion/varWood/'
METALS = 'vsco:VSCO 1 Percussion/varMetal/various/'
CYMBAL = 'vsco:Percussion/'

used = []


def src(name):
    """one recording as mono floats at 48k, starting at its first sound"""
    repo, path = name.split(':', 1)
    path += '.wav'
    if (repo, path) not in used:
        used.append((repo, path))
    f = os.path.join(CACHE, urllib.parse.quote(repo + '/' + path, safe=''))
    if not os.path.exists(f):
        os.makedirs(CACHE, exist_ok=True)
        with urllib.request.urlopen(REPO[repo] + urllib.parse.quote(path), timeout=60) as r:
            data = r.read()
        with open(f, 'wb') as o:
            o.write(data)
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', f, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, dtype='<f4').astype(float)
    return trim(x / np.abs(x).max())


def trim(x, th=-36):
    i = int(np.argmax(np.abs(x) > np.abs(x).max() * 10 ** (th / 20)))
    return x[max(0, i - 48):]


def freqs(n):
    return np.fft.rfftfreq(n, 1 / SR)


def shape(x, w):
    """filters by a magnitude curve"""
    n = len(x) + 4800
    return np.fft.irfft(np.fft.rfft(x, n) * w(np.maximum(freqs(n), 1)), n)[: len(x)]


def hp(x, f, k=4):
    return shape(x, lambda F: 1 / np.sqrt(1 + (f / F) ** k))


def lp(x, f, k=4):
    return shape(x, lambda F: 1 / np.sqrt(1 + (F / f) ** k))


def bump(x, f, db, width=0.5):
    return shape(x, lambda F: 10 ** (db / 20 * np.exp(-((np.log2(F / f) / width) ** 2))))


def pitch(x, r):
    """plays x at rate r, a number or a curve over the output"""
    top = np.max(r)
    if top > 1:
        x = lp(x, 21000 / top, 24)
    if np.isscalar(r):
        at = np.arange(int(len(x) / r)) * r
    else:
        at = np.cumsum(np.r_[0, np.interp(np.linspace(0, 1, len(x) * 4), np.linspace(0, 1, len(r)), r)])
        at = at[at < len(x) - 3]
    i = np.clip(at.astype(int), 1, len(x) - 3)
    t = at - i
    a, b, c, d = x[i - 1], x[i], x[i + 1], x[i + 2]
    return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))


def cut(x, secs, fade=0.4, at=0.0, rise=0.002):
    """a slice with a smooth end; fade is the share of it that fades"""
    n = int(secs * SR)
    x = x[int(at * SR):][:n]
    x = np.r_[x, np.zeros(n - len(x))].copy()
    k = int(n * fade)
    x[n - k:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, k))
    a = max(2, int(rise * SR))
    x[:a] *= np.linspace(0, 1, a)
    return x


def mix(*parts):
    """(sound, level in db, seconds) triples summed; each is levelled by its loudest moment first"""
    n = max(int(at * SR) + len(x) for x, _, at in parts)
    out = np.zeros(n)
    for x, db, at in parts:
        i = int(at * SR)
        out[i: i + len(x)] += x / loud(x) * 10 ** (db / 20)
    return out


def loud(x):
    """the loudest 60 ms as a phone speaker plays it and an ear weighs it"""
    n = len(x) + 4800
    F = np.maximum(freqs(n), 1)
    f2 = F * F
    a = 12194**2 * f2**2 / ((f2 + 20.6**2) * np.sqrt((f2 + 107.7**2) * (f2 + 737.9**2)) * (f2 + 12194**2)) * 1.2589
    y = np.fft.irfft(np.fft.rfft(x, n) * a / np.sqrt(1 + (330 / F) ** 6), n)
    w = int(0.06 * SR)
    k = np.r_[0, np.cumsum(y * y)]
    return np.sqrt((k[w:] - k[:-w]).max() / w)


def loop(x, at, secs, cross=0.5):
    """a tone that can repeat its last `secs` seconds without a seam; returns the sound and where the repeat begins"""
    a, n, k = int(at * SR), int(secs * SR), int(cross * SR)
    y = x[: a + n].copy()
    t = np.linspace(0, 1, k)
    y[-k:] = y[-k:] * np.sqrt(1 - t) + x[a - k: a] * np.sqrt(t)
    return y, at


def steady(x, tau=0.25):
    """evens out slow swells so a loop doesn't pulse"""
    k = int(tau * SR)
    y = np.r_[np.full(k, x[:k].std()), x, np.full(k, x[-k:].std())] ** 2
    e = np.sqrt(np.maximum(shape(y, lambda F: np.exp(-((F * tau) ** 2))), 0))[k:-k]
    return x / (e + e.max() * 0.05)


# --- voices: a small throat, sung harmonic by harmonic so nothing aliases ---

VOWEL = {
    'a': (820, 1250, 2700, 3700),
    'o': (480, 860, 2500, 3500),
    'u': (330, 760, 2300, 3400),
    'i': (300, 2250, 2950, 3700),
    'e': (520, 1900, 2600, 3600),
    'y': (320, 1700, 2300, 3400),
    'm': (260, 1050, 2200, 3300),
    'w': (290, 640, 2250, 3300),
}
WIDTH = (80, 110, 170, 260)


def curve(points, n):
    t, v = zip(*points)
    return np.interp(np.linspace(0, 1, n), t, v)


def throat(secs, f0, mouth, amp, size=1.5, tilt=1.1, breath=0.12, growl=(0, 0), wob=(0, 0), chest=0.5, seed=1):
    """a little creature's voice: pitch, vowels and loudness are (time 0..1, value) points; size > 1 is a smaller head, chest the weight of the lowest partial"""
    rng = np.random.default_rng(seed)
    n = int(secs * SR)
    t = np.arange(n) / SR
    f = curve(f0, n)
    # a living voice never holds quite still
    drift = np.interp(t, np.arange(0, secs + 0.05, 0.02), rng.normal(0, 1, len(np.arange(0, secs + 0.05, 0.02))))
    f = f * (1 + 0.006 * drift) * (1 + wob[1] * np.sin(2 * np.pi * wob[0] * t) * np.minimum(1, t / (secs * 0.4)))
    ph = 2 * np.pi * np.cumsum(f) / SR
    form = [curve([(at, VOWEL[v][j] * size) for at, v in mouth], n) for j in range(4)]
    # smooth the mouth's corners
    k = np.hanning(int(0.03 * SR))
    form = [np.convolve(np.pad(y, len(k) // 2, 'edge'), k / k.sum(), 'same')[len(k) // 2: len(k) // 2 + n] for y in form]

    def tract(F):
        h = 1
        for Fj, B in zip(form, WIDTH):
            h = h / (1 - (F / Fj) ** 2 + 1j * F * B * size / Fj**2)
        return h

    out = np.zeros(n)
    for h in range(1, int(9000 / f.min()) + 1):
        F = f * h
        out += np.real(tract(F) * np.exp(1j * (h * ph))) * h**-tilt * np.clip((9500 - F) / 1500, 0, 1) * (chest if h == 1 else 1)
    # breath runs through the same mouth, strongest as the throat opens
    m, hop = 1024, 256
    noise = rng.normal(0, 1, n + m)
    air = np.zeros(n + m)
    win = np.hanning(m)
    G = np.fft.rfftfreq(m, 1 / SR)
    for i in range(0, n, hop):
        j = min(n - 1, i)
        g = 1
        for Fj, B in zip(form, WIDTH):
            g = g / np.abs(1 - (G / Fj[j]) ** 2 + 1j * G * B * 2 * size / Fj[j] ** 2)
        g = np.clip(g, 0, 12) * np.clip(G / 900, 0, 1) / (1 + (G / 7000) ** 4)
        air[i: i + m] += np.fft.irfft(np.fft.rfft(noise[i: i + m] * win) * g) * win
    air = air[:n] * (0.55 + 0.45 * np.cos(ph))
    x = out / out.std() + breath * air / air.std()
    if growl[1]:
        rate = growl[0] * (1 + 0.08 * drift)
        x = x * (1 - growl[1] * (0.5 + 0.5 * np.cos(2 * np.pi * np.cumsum(rate) / SR)) ** 2)
    return x * np.convolve(curve(amp, n), np.hanning(480) / np.hanning(480).sum(), 'same')


def mtof(m):
    return 440 * 2 ** ((m - 69) / 12)


banks = {'toys': [], 'band': []}


def put(bank, inst, root, x, start=None, level=0.0):
    """adds a clip: root is the midi pitch it plays at rate 1, start where its loop begins"""
    peak = np.abs(x).max()
    y = x * 0.8 / peak
    # every clip comes out equally loud whatever its peak
    gain = 10 ** (level / 20) * 0.1 / loud(y)
    banks[bank].append((inst, root, y, start, gain))


def bake():
    # wood and felt
    for f, root in (('F3_vl3_rr1', 65.04), ('C4_vl3_rr2', 71.93), ('F4_vl3_rr1', 77.04), ('C5_vl3_rr1', 83.97), ('F5_vl3_rr1', 88.85)):
        put('toys', 'wood', root, cut(src(BALAFON + f + '_Mid'), 0.42, 0.5))
    for i, f in enumerate(('wood_click_pp_rr1', 'wood_click_pp_rr3', 'wood_click_mp')):
        x = pitch(src(WOODBLOCK + f), 0.8 + 0.03 * i)
        felt = pitch(src(BONGO + 'BongoL_HitMuted2_v1_rr%d_Mid' % (1 + i % 2)), 1.7)
        put('toys', 'tok', 62, mix((cut(x, 0.12, 0.7), 0, 0), (cut(felt, 0.1, 0.7), -4, 0)))
    for i, f in enumerate(('BongoH_HitMuted1_v2_rr1_Mid', 'BongoH_HitMuted1_v2_rr2_Mid')):
        drum = pitch(src(FRAME + 'HDrumL_HitMuted_v3_rr%d_Sum' % (i + 1)), 1.15)
        knock = pitch(src('vsco:VSCO 1 Percussion/varWood/log_drum/slitdrum2_mp_%d' % (i + 1)), 0.9)
        put('toys', 'thump', 66, lp(mix((cut(pitch(src(BONGO + f), 1.1), 0.22, 0.6), 0, 0), (cut(drum, 0.3, 0.7), -2, 0), (cut(knock, 0.16, 0.6), -5, 0.002)), 3800))

    # shells: broken glass slowed until it is thin china, over a wooden tick
    glass = [pitch(src(MISC + 'glass_break%d' % n), r) for n, r in ((2, 0.40), (3, 0.42), (4, 0.38), (6, 0.36))]
    for i, g in enumerate(glass):
        tick = pitch(src(WOODS + ('claves_mf', 'claves_mp', 'claves_mf_2', 'claves_mf_3')[i]), 0.42 + 0.04 * i)
        bit = pitch(src(WOODS + 'slapstick_quiet%d' % (1 + i % 2)), 0.72)
        x = mix((cut(g, 0.13 + 0.03 * i, 0.6), 0, 0.004), (cut(tick, 0.05, 0.7), -1, 0), (cut(bit, 0.07, 0.8), -3, 0.002))
        put('toys', 'shell', 84, lp(hp(x, 420), 4600))
    for i, n in enumerate((7, 8)):
        g = pitch(src(MISC + 'glass_break%d' % n), 0.42)
        grit = pitch(src(WOODS + 'maraca1'), 0.4)
        snap = pitch(src(WOODS + 'slapstick_quiet%d' % (i + 1)), 0.62)
        x = mix((cut(g, 0.5, 0.6), 0, 0.006), (cut(grit, 0.25, 0.7), -8, 0.01), (cut(snap, 0.11, 0.7), 1, 0), (cut(glass[i], 0.2, 0.6), -4, 0.07 + 0.03 * i))
        put('toys', 'crunch', 84, lp(hp(x, 380), 4600))

    # air: a cabasa's beads slowed to a sleeve brushing past, and a longer breath cut from a cymbal swell
    for f, r in (('cabasa_3', 0.34), ('cabasa_5', 0.38)):
        x = cut(lp(hp(pitch(src(METALS + f), r), 500), 3600), 0.34, 0.75, rise=0.07)
        put('toys', 'swish', 74, x)
    swell = src(CYMBAL + 'susCymb1-cresc-Short_v1')
    x = lp(hp(swell, 420), 3800)[int(0.35 * SR): int(1.45 * SR)]
    k = np.linspace(0, 1, len(x))
    put('toys', 'swell', 74, x * k**0.8 * np.clip((1 - k) / 0.12, 0, 1), level=-2)
    x = lp(hp(pitch(src(WOODS + 'maraca_shake'), 0.5), 350), 3800)
    put('toys', 'sand', 66, cut(x, 0.8, 0.6, at=1.1, rise=0.1))

    # the splicer's crank: one slow turn of a wooden ratchet, played ever faster
    x = src(RATCHET + 'Ratchet2_Slow_rr1_Mid')
    put('toys', 'crank', 66, cut(lp(hp(pitch(x[int(0.3 * SR):], np.linspace(0.3, 0.75, 32)), 300), 4000), 0.85, 0.08, rise=0.02))

    # a cork: a tight little drum whose pitch jumps up as it leaves the bottle
    x = pitch(src(BONGO + 'BongoH_HitMuted1_v3_rr2_Mid'), np.linspace(1.0, 3.4, 40) ** 1.1)
    put('toys', 'pop', 74, lp(mix((cut(x, 0.09, 0.5), 0, 0), (cut(pitch(src(WOODBLOCK + 'wood_click_pp_rr2'), 1.0), 0.04, 0.8), -9, 0)), 4200))
    b = [src(MISC + f) for f in ('bubbles', 'bubbles2', 'bubbles4')]
    for i, (j, at) in enumerate(BUBBLES):
        x = b[j][int(at * SR): int((at + 0.2) * SR)]
        put('toys', 'bubble', 74, cut(lp(hp(pitch(x, 2.3), 380), 4200), 0.085, 0.4, rise=0.012))

    # shove off: a rubber twang, a coconut wrapped in felt, and something falling in the sea
    t = np.linspace(0, 1, 400)
    x = src('vsco:Strings/Cello Section/pizzT/pizzT_D4_v1_RR1')
    x = pitch(x, 1 + 0.75 * np.exp(-t * 16) + 0.16 * np.exp(-t * 5) * np.sin(2 * np.pi * 14 * t))
    put('toys', 'twang', 74, mix((cut(x, 0.42, 0.6), 0, 0), (cut(pitch(src(HARP + 'D3_v3_RR1'), 2 + 0.9 * np.exp(-t * 40)), 0.3, 0.7), -6, 0)))
    for i in range(3):
        nut = pitch(src('vsco:VSCO 1 Percussion/varWood/log_drum/slitdrum%d_mp_%d' % (i, i + 1)), 1.5 - 0.35 * t)
        meat = pitch(src(BONGO + 'BongoL_HitMuted2_v2_rr%d_Mid' % (1 + i % 2)), 1.9 - 0.7 * t**0.5)
        put('toys', 'bonk', 69, lp(mix((cut(nut, 0.14, 0.7), 0, 0), (cut(meat, 0.16, 0.7), 0, 0)), 2200, 3))
    sea = lp(hp(src(OCEAN + 'OceanDrum_Sus_3_Mid')[9 * SR: 10 * SR], 350), 3200)
    k = np.arange(len(sea)) / SR
    plop = lp(hp(pitch(b[0][int(0.6 * SR): int(1.5 * SR)], 1.5), 350), 3000)
    put('toys', 'splash', 74, mix((cut(sea * np.minimum(1, k / 0.012) * np.exp(-k / 0.16), 0.7, 0.5), 0, 0), (cut(plop, 0.5, 0.7), -4, 0.05)))

    # voices, two per family
    say = []
    scrape = pitch(src(WOODS + 'guiro_short5'), 0.95)
    for v, (mouth, s) in enumerate((([(0, 'e'), (1, 'i')], 1.75), ([(0, 'y'), (0.6, 'e'), (1, 'e')], 1.65))):
        x = throat(0.2, [(0, 660), (0.25, 760), (1, 740)], mouth, [(0, 0), (0.08, 1), (0.6, 0.8), (1, 0)], s, 0.75, 0.35, (31, 0.97), chest=0.4, seed=3 + v)
        say.append(('crawler', 78, mix((x, 0, 0), (cut(scrape, 0.15, 0.6, at=0.015 * v), 0, 0))))
    skin = src(BONGO + 'BongoH_HitMuted1_v1_rr1_Mid')
    for v, mouth in enumerate(([(0, 'w'), (0.35, 'o'), (0.7, 'i'), (1, 'y')], [(0, 'm'), (0.25, 'a'), (0.7, 'o'), (1, 'w')])):
        f = [(0, 300), (0.12, 520), (0.35, 610), (0.6, 820), (1, 900)]
        x = throat(0.26, f, mouth, [(0, 0), (0.07, 1), (0.5, 0.75), (0.8, 0.3), (1, 0)], 1.6, 0.8, 0.12, wob=(21, 0.035), seed=11 + v)
        say.append(('hopper', 74, mix((x, 0, 0), (cut(pitch(skin, 1.5), 0.1, 0.7), -3, 0))))
    for v, (f, root, at) in enumerate((('Typical/Sustains/SusVib/StdOcarina_SusVib_C5', 84.25, 0), ('Small/Sustain/ocarina_D5_sustain0', 85.95, 0))):
        x = cut(src(OCARINA + f), 0.62, 0.35, at=at, rise=0.03)
        w = throat(0.62, [(0, 900), (0.15, mtof(root)), (1, mtof(root))], [(0, 'u'), (0.5, 'y'), (1, 'u')], [(0, 0), (0.1, 1), (0.7, 0.8), (1, 0)], 1.8, 1.8, 1.1, wob=(6.5, 0.012), chest=1, seed=21 + v)
        say.append(('glider', root, mix((x, 0, 0), (w, -9, 0))))
    for v in range(2):
        f = [(0, 330), (0.35, 420), (0.75, 640), (1, 860)] if v == 0 else [(0, 420), (0.4, 480), (1, 740)]
        x = throat(0.15, f, [(0, 'm'), (0.4, 'o'), (0.8, 'u'), (1, 'w')], [(0, 0), (0.12, 1), (0.55, 0.9), (0.9, 0)], 1.5, 0.95, 0.08, seed=31 + v)
        j, at = BUBBLES[v]
        bub = cut(lp(hp(pitch(b[j][int(at * SR): int((at + 0.2) * SR)], 2.2), 380), 4200), 0.09, 0.4, rise=0.01)
        say.append(('swimmer', 71, mix((x, 0, 0), (bub, 1, 0))))
    reed = src(BASSOON + 'A2_v1_rr1')
    for v, mouth in enumerate(([(0, 'm'), (0.35, 'o'), (0.7, 'e'), (1, 'm')], [(0, 'm'), (0.3, 'u'), (0.6, 'a'), (1, 'o')])):
        f = [(0, 200), (0.3, 228), (0.7, 215), (1, 180)]
        x = throat(0.34, f, mouth, [(0, 0), (0.12, 0.8), (0.5, 1), (1, 0)], 1.35, 0.7, 0.3, (24, 0.6), seed=41 + v)
        say.append(('burrower', 57, bump(mix((x, 0, 0), (cut(reed, 0.3, 0.6), -4, 0.01)), 900, 4, 0.8)))
    for v, mouth in enumerate(([(0, 'm'), (0.18, 'i'), (0.5, 'a'), (0.85, 'u'), (1, 'w')], [(0, 'm'), (0.3, 'y'), (0.65, 'e'), (1, 'u')])):
        f = [(0, 535), (0.25, 662), (0.55, 655), (1, 500)]
        g = (0, 0) if v == 0 else (27, 0.45)
        x = throat(0.55, f, mouth, [(0, 0), (0.15, 0.8), (0.45, 1), (0.8, 0.45), (1, 0)], 1.55, 0.7, 0.16, g, (7, 0.008), seed=51 + v)
        say.append(('stalker', 76, x))
    for v, mouth in enumerate(([(0, 'e'), (0.2, 'a'), (1, 'o')], [(0, 'y'), (0.25, 'u'), (1, 'o')])):
        f = [(0, 560), (0.12, 587), (1, 587)]
        amp = [(0, 0), (0.07, 1), (0.5, 0.6), (1, 0)]
        x = throat(0.42, f, mouth, amp, 1.5, 1.05, 0.2, wob=(5.5, 0.008), seed=61 + v)
        y = throat(0.42, [(a, c * 1.006) for a, c in f], mouth, amp, 1.62, 1.05, 0.2, wob=(4.9, 0.009), seed=71 + v)
        say.append(('bloomer', 74, mix((x, 0, 0), (y, -2, 0.008), (cut(src(CHIME + 'D4_r01_main'), 0.42, 0.6), -4, 0))))
    ring = src(GLASS + 'Fast/glass2_F#4_Fast_1_Main')
    for v, mouth in enumerate(([(0, 'u'), (0.5, 'o'), (1, 'u')], [(0, 'w'), (0.5, 'y'), (1, 'u')])):
        x = throat(0.7, [(0, 600), (0.3, 659), (1, 652)], mouth, [(0, 0), (0.3, 0.9), (0.55, 1), (1, 0)], 1.5, 1.6, 0.35, wob=(4.6, 0.018), chest=0.7, seed=81 + v)
        say.append(('drifter', 76, mix((x, 0, 0), (cut(pitch(ring[int((3 + v) * SR):], 659 / 732.7), 0.7, 0.6, rise=0.2), -1, 0))))
    for fam, root, x in say:
        put('toys', fam, root, lp(hp(x, 170), 5200))

    # the band
    for f, root in (('F3_med_01', 65), ('C4_med_01', 72.05), ('G4_med_01', 78.98), ('F5_med_01', 88.98)):
        put('band', 'marimba', root, cut(hp(src(MARIMBA + f), 90), 1.0, 0.6))
    for f, root in (('D3', 62.03), ('As3', 70.03), ('D4', 74), ('Fs4', 78.05), ('As4', 82.01), ('D5', 85.97), ('Gs5', 91.96)):
        put('band', 'harp', root, cut(lp(src(HARP + f.replace('s', '#') + '_v3_RR1'), 5500, 2), 1.5 if root < 80 else 1.0, 0.7))
    for f, root in (('As3', 70.04), ('D4', 74.01), ('A4', 81.01), ('Fs5', 90.01)):
        put('band', 'chime', root, cut(src(CHIME + f.replace('s', '#') + '_r01_main'), 1.8, 0.7))
    for f, root in (('D4_v2', 74), ('A4_v2', 81), ('E5_v2', 88)):
        put('band', 'vibes', root, cut(src(VIBES + f + '_rr1_Main'), 1.7, 0.75))
    for f, root in (('G5_01', 91.12), ('C6_01', 96.16)):
        put('toys', 'glock', root, cut(lp(src(GLOCK + f), 5000), 1.0, 0.7))
    for f, root in (('D4', 73.96), ('Fs4', 78), ('D5', 86)):
        put('band', 'toot', root, cut(src(RECORDER + f.replace('s', '#') + '_rr1_Main'), 0.26, 0.35))
    for f, root in (('C4', 72.12), ('Fs4', 77.98), ('C5', 84.25)):
        put('band', 'flute', root, cut(src(OCARINA + 'Typical/Sustains/SusVib/StdOcarina_SusVib_' + f.replace('s', '#')), 1.2, 0.4))
    for f, root in (('A2_v2_1', 57), ('C3_v2_1', 60), ('D4_v1_1', 74)):
        put('band', 'horn', root, cut(src(HORN + f), 1.6, 0.35))
    for f, root in (('G2_v2', 54.95), ('D3_v1', 62.05), ('A3_v2', 68.9), ('E4_v2', 76), ('D5_v1', 86)):
        x = src(VIOLINS + f)[int(0.12 * SR):]
        put('band', 'strings', root, *loop(lp(steady(x[: 5 * SR]), 5000), 0.9, 2.0))
    for f, root in (('Fast/glass1_D#4_Fast_1_main', 75.21), ('Fast/glass4_D5_Fast_1_Main', 86.02)):
        x = steady(src(GLASS + f)[3 * SR: 9 * SR])
        put('band', 'glass', root, *loop(x, 0.6, 2.6))
    # a finger down the bars, black keys brought to d
    for f in ('up_pentatonic_med_02', 'down_pentatonic_med_02'):
        x = lp(pitch(src(GLISS + f), 2 ** (-4.14 / 12)), 5200)
        put('band', 'gliss' if f[0] == 'u' else 'fall', 74, cut(x, 1.7, 0.55, at=0.25 if f[0] == 'u' else 0.1))
    put('band', 'tree', 74, cut(lp(hp(pitch(src(METALS + 'windchimes_fastAsc1'), 0.42), 700), 4800), 1.8, 0.6))
    put('band', 'crash', 74, cut(lp(hp(pitch(src(CYMBAL + 'cymbal-crash1_pp_rr2'), 0.8), 260), 4500), 1.7, 0.85))
    drum = pitch(src(FRAME + 'HDrumL_Hit_v3_rr1_Sum'), 1.25)
    put('band', 'boom', 62, lp(mix((cut(drum, 0.8, 0.8), 0, 0), (cut(src(BONGO + 'BongoL_HitMuted2_v3_rr1_Mid'), 0.25, 0.7), -4, 0)), 3000))
    # the sea is steel beads rolling in a drum, slowed
    x = steady(lp(hp(pitch(src(OCEAN + 'OceanDrum_Sus_2_Mid')[SR: 14 * SR], 0.7), 220), 1700, 3), 1.5)
    put('band', 'sea', 62, *loop(x, 1.6, 9.0, 1.5))


# where a single clean bubble rises in each take, in seconds: (take, start)
BUBBLES = ((0, 0.62), (1, 0.98), (0, 0.98))


def write():
    os.makedirs(OUT, exist_ok=True)
    lines = []
    for bank, clips in banks.items():
        gap = np.zeros(int(0.06 * SR))
        parts, at = [gap], len(gap)
        for inst, root, x, start, gain in clips:
            head = f"['{inst}', {root}, {at / SR:.4f}, {len(x) / SR:.4f}, {gain:.4f}"
            lines.append(f"  {bank}: {head}" + (f", {start}]" if start is not None else ']'))
            parts += [x, gap]
            at += len(x) + len(gap)
        pcm = np.concatenate(parts).astype('<f4').tobytes()
        out = os.path.join(OUT, bank + '.ogg')
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-map_metadata', '-1', '-c:a', 'libopus', '-b:a', '72k', '-application', 'audio', out], input=pcm, check=True)
        print(bank, len(clips), 'clips', round(at / SR, 1), 's', os.path.getsize(out) // 1024, 'KB')
    ts = '// written by scripts/menagerie/sounds.py\n\n/** instrument, midi pitch at rate 1, start, length, gain, where its loop begins */\nexport type Clip = [inst: string, root: number, at: number, secs: number, gain: number, loop?: number];\n\nexport const BANKS: Record<\'toys\' | \'band\', Clip[]> = {\n'
    for bank in banks:
        ts += f'  {bank}: [\n' + ''.join('    ' + s.split(': ', 1)[1] + ',\n' for s in lines if s.startswith(f'  {bank}:')) + '  ],\n'
    with open(os.path.join(OUT, '../audio-bank-index.ts'), 'w') as f:
        f.write(ts + '};\n')
    with open(os.path.join(OUT, 'CREDITS.txt'), 'w') as f:
        f.write(CREDITS)
        for r, p in used:
            page = REPO[r].replace('raw.githubusercontent.com', 'github.com').replace(commit(r), 'blob/' + commit(r))
            f.write(f'{os.path.basename(p)}\n  {AUTHOR[r]} | CC0 1.0 | {page}{urllib.parse.quote(p)}\n')


def commit(repo):
    return REPO[repo].rstrip('/').rsplit('/', 1)[1]


AUTHOR = {'vcsl': 'Versilian Studios LLC (VCSL)', 'vsco': 'Sam Gossner and Simon Dalzell, Versilian Studios (VSCO 2 CE)'}
CREDITS = """toys.ogg and band.ogg are baked by scripts/menagerie/sounds.py from the recordings below
(cut, retuned, filtered and layered) plus creature voices synthesised by that script.

Every recording comes from one of two libraries, both released under CC0 1.0 Universal
(https://creativecommons.org/publicdomain/zero/1.0/), checked in each repository's LICENSE file on 2026-12-21:

Versilian Community Sample Library (VCSL), Versilian Studios LLC
  https://github.com/sgossner/VCSL
  its README: "This collection is under a Creative Commons 0 license."
VSCO 2: Community Edition, Versilian Studios
  recorded by Sam Gossner and Simon Dalzell, sample cutting by Elan Hickler/Soundemote
  https://github.com/sgossner/VSCO-2-CE, http://vis.versilstudios.net/vsco-community.html
  its Readme.txt allows any use and kindly asks for this credit

Files used: name, author, licence, page

"""


if __name__ == '__main__':
    bake()
    write()
