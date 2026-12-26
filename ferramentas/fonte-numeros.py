# Gera fontes/wealth-num.woff2: números em pixel 5x7 desenhados para o Wealth
# (cada dígito bem diferente do outro). Rodar: python3 ferramentas/fonte-numeros.py
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
import os
P = 100  # um pixel = 100 unidades (1000 por em)
GROSSO = 45  # cada traço vai 0,45 pixel para a direita: números mais encorpados, buracos ainda abertos
G = {  # linhas de cima para baixo; a última linha de cada desenho fica na linha de base
 "zero":  [".###.","#...#","#...#","#...#","#...#","#...#",".###."],
 "one":   ["..#..",".##..","#.#..","..#..","..#..","..#..","#####"],
 "two":   [".###.","#...#","....#","...#.","..#..",".#...","#####"],
 "three": ["####.","....#","....#",".###.","....#","....#","####."],
 "four":  ["...#.","..##.",".#.#.","#..#.","#####","...#.","...#."],
 "five":  ["#####","#....","####.","....#","....#","#...#",".###."],
 "six":   ["..##.",".#...","#....","####.","#...#","#...#",".###."],
 "seven": ["#####","....#","...#.","..#..",".#...",".#...",".#..."],
 "eight": [".###.","#...#","#...#",".###.","#...#","#...#",".###."],
 "nine":  [".###.","#...#","#...#",".####","....#","...#.",".##.."],
 "R":     ["####.","#...#","#...#","####.","#.#..","#..#.","#...#"],
 "plus":  ["..#..","..#..","#####","..#..","..#.."],
 "hyphen":["####"],
 "uni2212":["####"],
 "period":["#"],
}
BASE = {"plus": 1, "hyphen": 3, "uni2212": 3}  # linha (de baixo) onde fica a última linha
ESP = {"comma": (2, [".#",".#","#."], -1), "dollar": (5, ["..#..",".####","#.#..","#.#..",".###.","..#.#","..#.#","####.","..#.."], -1)}
UNI = {"zero":48,"one":49,"two":50,"three":51,"four":52,"five":53,"six":54,"seven":55,"eight":56,"nine":57,
       "R":82,"plus":43,"hyphen":45,"uni2212":0x2212,"period":46,"comma":44,"dollar":36,"space":32}
def desenhar(linhas, base):
    pen = TTGlyphPen(None); n = len(linhas)
    for i, l in enumerate(linhas):
        y = (base + n - 1 - i) * P; x = 0
        while x < len(l):
            if l[x] == "#":
                x0 = x
                while x < len(l) and l[x] == "#": x += 1
                pen.moveTo((x0*P, y)); pen.lineTo((x0*P, y+P)); pen.lineTo((x*P+GROSSO, y+P)); pen.lineTo((x*P+GROSSO, y)); pen.closePath()
            else: x += 1
    return pen.glyph()
glifos, larg = {}, {}
e = TTGlyphPen(None); glifos[".notdef"] = e.glyph(); larg[".notdef"] = (600, 0)
e = TTGlyphPen(None); glifos["space"] = e.glyph(); larg["space"] = (300, 0)
for nome, l in G.items():
    glifos[nome] = desenhar(l, BASE.get(nome, 0)); w = max(len(x) for x in l)
    larg[nome] = ((6 if nome[0] in "ztfsen" or nome in ("R",) else w + 1) * P if nome not in ("period",) else 2*P, 0)
for nome, (w, l, base) in ESP.items():
    glifos[nome] = desenhar(l, base); larg[nome] = ((w + 1) * P, 0)
for n in ("plus",): larg[n] = (600, 0)
for n in ("hyphen", "uni2212"): larg[n] = (500, 0)
ordem = [".notdef","space"] + [k for k in glifos if k not in (".notdef","space")]
fb = FontBuilder(1000, isTTF=True); fb.setupGlyphOrder(ordem)
fb.setupCharacterMap({v: k for k, v in UNI.items()}); fb.setupGlyf(glifos)
fb.setupHorizontalMetrics({k: (larg[k][0], 0) for k in ordem})
fb.setupHorizontalHeader(ascent=900, descent=-200)
fb.setupNameTable({"familyName": "Wealth Num", "styleName": "Regular"})
fb.setupOS2(sTypoAscender=900, sTypoDescender=-200, usWinAscent=900, usWinDescent=200, sxHeight=700, sCapHeight=700)
fb.setupPost(); fb.setupHead(unitsPerEm=1000)
aqui = os.path.dirname(os.path.abspath(__file__))
fb.font.flavor = None; fb.save(os.path.join(aqui, "..", "fontes", "wealth-num.ttf"))
fb.font.flavor = "woff2"; fb.save(os.path.join(aqui, "..", "fontes", "wealth-num.woff2"))
print("ok")
