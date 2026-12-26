# Moeda de pixel (desenho próprio) para o ícone do Wealth.
import sys
from PIL import Image
N = 24
OUT, DK, G, Y, L, W, O = (70,44,0), (176,110,0), (240,170,10), (255,208,36), (255,232,130), (255,250,225), (226,128,0)
W_ = [3,5,6,7,8,8,9,9,10,10,10,10,9,9,8,8,7,6,5,3]
mask = [[False]*N for _ in range(N)]
for j, w in enumerate(W_):
    y = j + 2
    for x in range(12 - w, 12 + w): mask[y][x] = True
def dentro(x, y): return 0 <= x < N and 0 <= y < N and mask[y][x]
def borda(x, y, k=1):
    return any(not dentro(x + dx, y + dy) for dx in range(-k, k + 1) for dy in range(-k, k + 1) if abs(dx) + abs(dy) <= k)
g = [[None]*N for _ in range(N)]
for y in range(N):
    for x in range(N):
        if not mask[y][x]: continue
        if borda(x, y, 1): g[y][x] = OUT
        elif borda(x, y, 2): g[y][x] = L if (x + y) < 24 else DK
        elif borda(x, y, 3): g[y][x] = Y
        elif borda(x, y, 4): g[y][x] = G if (x + y) < 24 else O
        else: g[y][x] = Y
for (x, y) in [(6,6),(7,5),(6,7),(5,8),(8,4)]:
    if g[y][x] in (Y, L): g[y][x] = W
S = ["..XXXX..",
     ".XX..XX.",
     ".XX.....",
     "..XXXX..",
     ".....XX.",
     ".XX..XX.",
     "..XXXX.."]
ox, oy = 8, 9
for j, row in enumerate(S):
    for i, ch in enumerate(row):
        if ch == "X": g[oy + j][ox + i] = O
for y in (7, 8, 16, 17): g[y][11] = O; g[y][12] = O
def img(px, fundo):
    im = Image.new("RGB", (N, N), fundo)
    for y in range(N):
        for x in range(N):
            if g[y][x]: im.putpixel((x, y), g[y][x])
    pad = 3
    big = Image.new("RGB", (N + 2 * pad, N + 2 * pad), fundo); big.paste(im, (pad, pad))
    return big.resize((px, px), Image.NEAREST)
out = sys.argv[1]
for px, nome in [(512, "wealth-512.png"), (192, "wealth-192.png"), (180, "wealth-180.png"), (512, "icon-512.png"), (192, "icon-192.png"), (180, "apple-touch-icon.png")]:
    img(px, (14, 13, 10)).save(out + "/" + nome, optimize=True)
img(512, (14, 13, 10)).save("/tmp/icone/pixel-preview.png")
# moeda sem fundo para a tela de carregando (96 px, 4 px por quadradinho)
tr = Image.new("RGBA", (N, N), (0, 0, 0, 0))
for y in range(N):
    for x in range(N):
        if g[y][x]: tr.putpixel((x, y), g[y][x] + (255,))
tr.resize((N * 4, N * 4), Image.NEAREST).save(out + "/moeda-carregar.png", optimize=True)
