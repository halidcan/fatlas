"""3D linear-elastic FE model of a plate with longitudinal (gusset) attachments on both faces.

One eighth of the specimen: x along the load, y across the width, z through the thickness,
origin at the centre. The weld runs around the gusset end. Its surface is the 2D weld profile
(flank, toe arc, plate) swept at constant distance d from the gusset outline.
10-node tetrahedra, scikit-fem, conjugate gradients. Units mm, MPa, nominal stress 1 MPa.
Full penetration is assumed (no root gap).
"""
from dataclasses import dataclass
import numpy as np, scipy.sparse as sp, scipy.sparse.linalg as spl
from skfem import MeshTet, MeshTet2, Basis, FacetBasis, ElementTetP2, ElementVector, BilinearForm, LinearForm, asm
from skfem.helpers import ddot, sym_grad, trace
from scipy.spatial import Delaunay, cKDTree
from weldfe import E_MOD, NU
from meshview import surface


@dataclass
class Gusset:
    t: float = 12.0; W: float = 80.0          # plate thickness, width
    La: float = 140.0; s: float = 12.0; H: float = 40.0   # gusset length, thickness, height
    lh: float = 7.0; theta: float = 45.0      # weld leg, flank angle
    r: float = 7.0; e: float = 0.0            # toe radius, undercut
    L: float = 0.0                            # half length, 0 = automatic


def profile(g, d):
    """Weld surface height above the plate face at distance d from the gusset outline."""
    th = np.radians(g.theta); yc = g.r - g.e
    dc = g.lh + (g.r - np.cos(th)*yc)/np.sin(th)
    du = dc - g.r*np.sin(th); dl = dc + np.sqrt(max(g.r**2 - yc**2, 0))
    if yc - g.r*np.cos(th) >= g.lh*np.tan(th): raise ValueError('toe radius too large for this weld size')
    d = np.asarray(d, float); z = np.zeros_like(d)
    a = d <= du; z[a] = (g.lh - d[a])*np.tan(th)
    b = (d > du) & (d < dl); z[b] = yc - np.sqrt(np.maximum(g.r**2 - (d[b] - dc)**2, 0))
    return z, du, dl, dc


def dist(g, x, y):
    return np.hypot(np.maximum(x - g.La/2, 0), np.maximum(y - g.s/2, 0))


def plan_mesh(pts, seg, h, box):
    """Graded triangulation of the rectangle, conforming to the segments (NumPy/SciPy only)."""
    B = [pts]
    for i, j in seg:
        p, q = pts[i], pts[j]; l = np.hypot(*(q - p)); s = np.linspace(0, l, 1001); d = 1/h(p + s[:, None]/l*(q - p))
        I = np.r_[0, np.cumsum((d[1:] + d[:-1])/2*np.diff(s))]; n = max(1, int(np.ceil(I[-1])))
        B.append(p + np.interp(np.arange(1, n)/n*I[-1], I, s)[:, None]/l*(q - p))
    B = np.vstack(B); B = B[np.sort(np.unique(np.round(B, 9), axis=0, return_index=True)[1])]; bt = cKDTree(B); Q = []; H = float(h(B).max())
    nx, ny = int(np.ceil(box[0]/H)), int(np.ceil(box[1]/H)); C = (np.stack(np.meshgrid(np.arange(nx), np.arange(ny)), -1).reshape(-1, 2) + .5)*H
    while len(C):
        sp_ = H > 1.15*h(C); Q.append(C[~sp_]); C = C[sp_]; H /= 2
        C = np.vstack([C + H/2*np.array(o) for o in ((1, 1), (1, -1), (-1, 1), (-1, -1))]) if len(C) else C
    ok = lambda Q: Q[(Q[:, 0] > 0) & (Q[:, 1] > 0) & (Q[:, 0] < box[0]) & (Q[:, 1] < box[1]) & (bt.query(Q)[0] > .55*h(Q))]
    Q = ok(np.vstack(Q))
    for _ in range(8):
        P = np.vstack([B, Q]); T = Delaunay(P).simplices; E = np.vstack([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]); E = np.vstack([E, E[:, ::-1]])
        S = np.zeros_like(P); n = np.zeros(len(P)); np.add.at(S, E[:, 0], P[E[:, 1]]); np.add.at(n, E[:, 0], 1); Q = ok(S[len(B):]/n[len(B):, None])
    P = np.vstack([B, Q]); T = Delaunay(P).simplices; V = P[T]; A = np.abs(np.cross(V[:, 1] - V[:, 0], V[:, 2] - V[:, 0]))/2
    T = T[A > 1e-9*A.max()]; return P, np.sort(T, axis=1)


def build(g, n=10, nz=9, ratio=1.35, grow=0.30, hmax=None):
    _, du, dl, dc = profile(g, np.zeros(1))
    L = g.L or g.La/2 + dl + 5*g.t; b = g.W/2; a = g.La/2; hs = g.s/2; hmax = hmax or g.t/1.6
    h0 = g.r*np.radians(g.theta)/n; dk = np.linspace(du, dl, 7)
    pts = [(0, 0), (a, 0), (L, 0), (L, b), (0, b), (0, hs), (a, hs)]
    # points along the critical toe section keep the arc well described
    line = np.linspace(du, dl, n + 1); pts += [(a + q, 0) for q in line]
    seq = [1] + list(range(7, 7 + n + 1)) + [2]
    seg = [(0, 1), (2, 3), (3, 4), (4, 5), (5, 0), (5, 6), (6, 1)] + list(zip(seq[:-1], seq[1:]))

    def size(q):
        d = dist(g, q[:, 0], q[:, 1]); crit = np.sqrt(((q[:, None] - np.c_[a + dk, 0*dk][None])**2).sum(2)).min(1)
        toe_ = np.maximum(np.maximum(du - d, d - dl), 0)
        return np.minimum(np.minimum(hmax, h0*1.3 + grow*crit), 5*h0 + 0.45*toe_ + 0.05*crit + 0.4*hs)
    P, T = plan_mesh(np.array(pts, float), seg, lambda q: size(q), (L, b))
    d = dist(g, P[:, 0], P[:, 1]); top = g.t/2 + profile(g, d)[0]
    f = ratio**np.arange(nz)[::-1]; f = np.r_[0, np.cumsum(f)]/f.sum()
    np_ = len(P); X = [np.c_[P, top*q] for q in f]
    pr = [(T + k*np_, T + (k + 1)*np_) for k in range(nz)]
    ins = (P[:, 0] <= a + 1e-9) & (P[:, 1] <= hs + 1e-9)          # gusset above the weld
    ti = T[(P[T].mean(1)[:, 0] < a) & (P[T].mean(1)[:, 1] < hs)]
    idx = np.where(ins)[0]; ng = 5; lv = g.lh*np.tan(np.radians(g.theta)); zg = g.t/2 + lv + max(g.H - lv, 5)*(np.arange(1, ng + 1)/ng)**1.5
    mp = np.full(np_, -1); base = (nz + 1)*np_; low = lambda q: q + nz*np_
    prev = np.arange(np_) + nz*np_
    for k in range(ng):
        cur = np.full(np_, -1); cur[idx] = base + k*len(idx) + np.arange(len(idx))
        X.append(np.c_[P[idx], np.full(len(idx), zg[k])]); pr.append((prev[ti], cur[ti])); prev = cur
    X = np.vstack(X); tt = []
    for lo, up in pr:
        A, B, C = lo.T; D, E, F = up.T
        tt += [np.c_[A, B, C, F], np.c_[A, B, E, F], np.c_[A, D, E, F]]
    m1 = MeshTet(X.T, np.vstack(tt).T); m2 = MeshTet2.from_mesh(m1)
    # mid-side nodes of the weld surface: put back on the true profile
    Dl = m2.doflocs.copy(); nv = m1.p.shape[1]; ed = m1.edges
    is_top = np.zeros(len(X), bool); is_top[nz*np_:(nz + 1)*np_] = d > 1e-9
    onl = np.zeros(len(X), bool); onl[nz*np_:(nz + 1)*np_] = True
    s = np.where(onl[ed[0]] & onl[ed[1]] & (is_top[ed[0]] | is_top[ed[1]]))[0]
    mid = m1.p[:, ed].mean(1)
    key = {tuple(np.round(q, 8)): i for i, q in enumerate(Dl[:, nv:].T)}
    for k in s:
        q = mid[:, k]; i = key[tuple(np.round(q, 8))]
        dz = g.t/2 + profile(g, dist(g, q[:1], q[1:2]))[0][0] - q[2]
        lay = (top[ed[0, k] - nz*np_] + top[ed[1, k] - nz*np_])/2*(f[-1] - f[-2])
        Dl[2, nv + i] += np.clip(dz, -0.2*lay, 0.2*lay)      # keep thin surface elements valid
    return MeshTet2(Dl, m2.t), dict(L=L, du=du, dl=dl, dc=dc, a=a)


def run3d(g, tol=1e-7, verbose=False, **kw):
    mesh, q = build(g, **kw); el = ElementVector(ElementTetP2()); B = Basis(mesh, el, intorder=2)
    lam = E_MOD*NU/((1 + NU)*(1 - 2*NU)); mu = E_MOD/(2*(1 + NU))

    @BilinearForm(dtype=np.float64)
    def a(u, v, w):
        eu, ev = sym_grad(u), sym_grad(v); return lam*trace(eu)*trace(ev) + 2*mu*ddot(eu, ev)
    K = asm(a, B).tocsr()
    end = mesh.facets_satisfying(lambda x: np.abs(x[0] - q['L']) < 1e-8, boundaries_only=True)
    F = asm(LinearForm(lambda v, w: v[0]), FacetBasis(mesh, el, facets=end, intorder=4))
    D = np.unique(np.concatenate([B.get_dofs(lambda x, i=i: np.abs(x[i]) < 1e-9).all(f'u^{i+1}') for i in range(3)]))
    I = np.setdiff1d(np.arange(B.N), D); A = K[I][:, I]; del K
    s = 1/np.sqrt(A.diagonal()); A = sp.diags(s) @ A @ sp.diags(s); it = [0]
    def cb(_): it[0] += 1
    y, info = spl.cg(A, s*F[I], rtol=tol, maxiter=20000, callback=cb)
    if info: raise RuntimeError('CG did not converge')
    u = np.zeros(B.N); u[I] = s*y
    if verbose: print('dofs', B.N, 'iterations', it[0])
    return Res3(g, mesh, q, u)


class Res3:
    def __init__(s, g, mesh, q, u):
        s.g, s.mesh, s.q = g, mesh, q; e = ElementTetP2(); el = ElementVector(e)
        lam = E_MOD*NU/((1 + NU)*(1 - 2*NU)); mu = E_MOD/(2*(1 + NU))
        sc = Basis(mesh, e, intorder=1); ed = sc.element_dofs; s.ed, s.xyz, s.N = ed, sc.doflocs, sc.N
        s.el, s.u = el, u
        s.S = np.zeros((6, sc.N)); cnt = np.zeros(sc.N)
        for k in range(10):
            b = Basis(mesh, el, quadrature=(e.doflocs.T[:, k:k + 1], np.ones(1)))
            d = b.interpolate(u).grad[..., 0]; tr = d[0, 0] + d[1, 1] + d[2, 2]
            c = [lam*tr + 2*mu*d[i, i] for i in range(3)] + [mu*(d[0, 1] + d[1, 0]), mu*(d[1, 2] + d[2, 1]), mu*(d[0, 2] + d[2, 0])]
            np.add.at(cnt, ed[k], 1)
            for i in range(6): np.add.at(s.S[i], ed[k], c[i])
        s.S /= cnt; s.s1 = s.prin(s.S)

    @staticmethod
    def prin(S):
        M = np.array([[S[0], S[3], S[5]], [S[3], S[1], S[4]], [S[5], S[4], S[2]]]).transpose(2, 0, 1)
        return np.linalg.eigvalsh(M)[:, -1]

    def at(s, P):
        """Stress on the symmetry plane y=0 at points (x, z), linear interpolation on element faces."""
        from scipy.interpolate import LinearNDInterpolator, CloughTocher2DInterpolator
        if not hasattr(s, 'f'):
            c = s.q['a'] + s.q['dc']
            k = np.where((np.abs(s.xyz[1]) < 1e-9) & (np.abs(s.xyz[0] - c) < 4*s.g.t))[0]
            s.f = CloughTocher2DInterpolator(s.xyz[[0, 2]][:, k].T, s.S[:, k].T)
        return s.f(np.asarray(P, float))

    def summary(s, depths=()):
        g, q = s.g, s.q; x, y, z = s.xyz; d = x - q['a']
        k = np.where((np.abs(y) < 1e-9) & (d >= q['du'] - 1e-7) & (d <= q['dl'] + 1e-7) &
                     (np.abs(z - g.t/2 - profile(g, np.maximum(d, 0))[0]) < 1e-6))[0]
        m = k[np.argmax(s.s1[k])]; pm = np.array([x[m], z[m]]); c = np.array([q['a'] + q['dc'], g.t/2 + g.r - g.e])
        nm = (pm - c)/np.hypot(*(pm - c)); lo = np.array([q['a'] + q['dl'], g.t/2])
        dd_ = dist(g, x, y); w = (dd_ >= q['du'] - 1e-6) & (dd_ <= q['dl'] + 1e-6)
        out = dict(Kt=float(s.s1[m]), Kt_all=float(s.s1[w].max()),      # Kt_all: whole toe arc, all round
                   Kt_toe=float(s.s1[np.argmin((x - lo[0])**2 + y**2 + (z - lo[1])**2)]))
        if len(depths):
            dd = np.maximum(np.asarray(depths, float), 1e-3); nl = np.array([0, -1.0])
            out['path_max'] = s.prin(s.at(pm + nm*dd[:, None]).T); out['path_toe'] = s.prin(s.at(lo + nl*dd[:, None]).T)
        t = g.t; xt = q['a'] + g.lh
        v = s.at(np.array([[xt + .4*t, t/2 - 1e-6], [xt + t, t/2 - 1e-6]]))[:, 0]; out['Khs'] = float(1.67*v[0] - .67*v[1])
        return out


def assess3d(p):
    """Entry point for the web page. Same r = 1 mm model gives the hot spot and the notch stress."""
    import time; t0 = time.time()
    g = Gusset(**{k: float(p[k]) for k in ('t', 'W', 'La', 's', 'H', 'lh', 'theta') if k in p}, r=float(p.get('r', 1.0)))
    if not all(getattr(g, k) > 0 for k in ('t', 'W', 'La', 's', 'H', 'lh', 'theta', 'r')): raise ValueError('all dimensions must be positive')
    R = run3d(g, **(dict(n=6, nz=11, ratio=1.45, grow=.3))); d = np.linspace(0, min(2.0, .45*g.t), 21); o = R.summary(d)
    return dict(Khs=o['Khs'], Kn=o['Kt'], kw=o['Kt']/o['Khs'], depth=d.tolist(), path=np.asarray(o['path_max']).tolist(), surface=surface(R), dofs=int(3*R.N), seconds=round(time.time() - t0, 2))
