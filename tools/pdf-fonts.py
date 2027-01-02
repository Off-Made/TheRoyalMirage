"""
THE ROYAL MIRAGE - Caratteri del PDF "I tuoi dati" (4.9).

Il PDF vuole caratteri TrueType a spessore fisso: qui si ricavano da quelli
variabili di Google Fonts (licenza SIL OFL, vedi public/assets/fonts/OFL-*.txt),
tenendo solo le lettere latine, le cifre e i segni che servono. Cosi' pesano
pochi KB e si scaricano solo premendo "Scarica il PDF".

Uso:  pip install fonttools
      python tools/pdf-fonts.py <cartella con bigshouldersdisplay.ttf, bigshouldersinlinedisplay.ttf, manrope.ttf>
"""
import os
import sys

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

SRC = sys.argv[1]
OUT = 'public/assets/fonts/pdf/'
LATIN = [*range(0x20, 0x7F), *range(0xA0, 0x180), 0x218, 0x219, 0x21A, 0x21B, 0x1E9E, 0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026, 0x20AC, 0x2212]
LOGO = [ord(c) for c in 'THE ROYAL MIRAGE']

# nome, sorgente, spessore, lettere, cifre tutte larghe uguali (per le colonne di numeri)
JOBS = [
    ('logo', 'bigshouldersinlinedisplay', 900, LOGO, False),
    ('title', 'bigshouldersdisplay', 800, LATIN, False),
    ('text', 'manrope', 500, LATIN, True),
    ('bold', 'manrope', 750, LATIN, True),
]
os.makedirs(OUT, exist_ok=True)
for name, src, weight, chars, tabular in JOBS:
    f = instantiateVariableFont(TTFont(f'{SRC}/{src}.ttf'), {'wght': weight})
    if tabular:
        gsub = f['GSUB'].table
        sub = {}
        for fr in gsub.FeatureList.FeatureRecord:
            if fr.FeatureTag == 'tnum':
                for i in fr.Feature.LookupListIndex:
                    for st in gsub.LookupList.Lookup[i].SubTable:
                        sub.update(getattr(st, 'ExtSubTable', st).mapping)
        assert sub, 'niente cifre tabellari'
        for t in f['cmap'].tables:
            if t.isUnicode():
                for c, g in list(t.cmap.items()):
                    t.cmap[c] = sub.get(g, g)
    o = subset.Options()
    o.layout_features = []
    o.hinting = False
    o.glyph_names = False
    o.notdef_outline = True
    o.name_IDs = [1, 2, 4, 6]
    o.drop_tables += ['GSUB', 'GPOS', 'GDEF', 'STAT', 'DSIG', 'gasp', 'meta', 'MVAR']
    s = subset.Subsetter(o)
    s.populate(unicodes=chars)
    s.subset(f)
    f.save(f'{OUT}{name}.ttf')
    print(name, os.path.getsize(f'{OUT}{name}.ttf'), 'byte,', len(f.getGlyphOrder()), 'segni')
