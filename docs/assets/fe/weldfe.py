"""2D plane-strain, linear-elastic FE model of welded joints.

Solver: scikit-fem, 6-node curved triangles. Mesher: graded points + Delaunay (NumPy/SciPy only, runs in Pyodide).
Units: mm, MPa. The nominal stress range is 1 MPa, so stresses are factors.

Axes: x along the loading direction, x = 0 at the attachment / weld centre line,
y = 0 on the plate surface that carries the weld toe, plate below (y < 0).

joint = 'fillet' : transverse attachment, T-joint or non-load-carrying cruciform
joint = 'butt'   : butt weld
sides = 2        : weld on both plate faces, mid-plane symmetry, quarter model
sides = 1        : weld on one face only, half model
"""
from dataclasses import dataclass, asdict
import numpy as np
from scipy.spatial import Delaunay, cKDTree
from skfem import (MeshTri, MeshTri2, Basis, FacetBasis, ElementTriP2, ElementVector,
                   BilinearForm, LinearForm, asm, solve, condense)
from skfem.helpers import ddot, sym_grad, trace, eye, grad

E_MOD, NU = 206000.0, 0.3


@dataclass
class Joint:
    joint: str = 'fillet'
    t: float = 12.0        # plate thickness
    s: float = 12.0        # attachment thickness (fillet) / weld cap width (butt)
    H: float = 50.0        # attachment height
    lh: float = 5.657      # weld leg on the plate, to the sharp toe
    theta: float = 45.0    # flank angle, degrees
    h: float = 2.0         # butt: cap height
    r: float = 1.0         # toe radius
    e: float = 0.0         # undercut depth
    sides: int = 2
    gap: bool = False      # unfused root face under the attachment (fillet, sides=2 or 1)
    load: str = 'axial'    # 'axial' or 'bending' (constant moment, weld side in tension)
    L: float = 0.0         # half length of the model; 0 = automatic


def toe(j):
    """Centre, start angle and end angle of the toe arc, and its end points."""
    th = np.radians(j.theta)
    xt = j.s/2 + (j.lh if j.joint == 'fillet' else 0.0)
    yc = j.r - j.e
    xc = xt + (j.r - np.cos(th)*yc)/np.sin(th)
    up = np.array([xc - j.r*np.sin(th), yc - j.r*np.cos(th)])       # tangent point on the flank
    lo = np.array([xc + np.sqrt(max(j.r**2 - yc**2, 0.0)), 0.0])    # end on the plate surface
    return xt, np.array([xc, yc]), up, lo


def outline(j, narc):
    th = np.radians(j.theta)
    xt, c, up, lo = toe(j)
    L = j.L or max(xt + 6*j.t, 80.0)
    yb = -j.t/2 if j.sides == 2 else -j.t
    a1 = np.arctan2(*(up - c)[::-1]); a0 = np.arctan2(*(lo - c)[::-1])
    a = np.linspace(a0, a1, narc + 1)
    arc = c[:, None] + j.r*np.array([np.cos(a), np.sin(a)])
    pts = [(0, yb), (L, yb), (L, 0)] + list(zip(*arc))
    if j.joint == 'fillet':
        lv = j.lh*np.tan(th)
        if up[1] >= lv: raise ValueError('toe radius too large for this weld size')
        pts += [(j.s/2, lv), (j.s/2, lv + max(j.H - lv, 5)), (0, lv + max(j.H - lv, 5))]
    else:
        xh = xt - j.h/np.tan(th)
        if up[1] >= j.h or xh < 0: raise ValueError('butt weld cap too small for this radius')
        pts += [(xh, j.h), (0, j.h)]
    if j.gap and j.joint == 'fillet':                              # slit 0.05 mm high
        g = 0.05; pts += [(0, g), (j.s/2, g/2), (0, 0.0)]
    return np.array(pts, float), c, up, lo, xt, L, yb


def inside(P, q):
    """Even-odd rule: points q (n x 2) inside polygon P."""
    x, y = q.T; r = np.zeros(len(q), bool); X, Y = P[:, 0], P[:, 1]; k = np.roll(np.arange(len(P)), 1)
    for i, j in enumerate(k):
        if Y[i] != Y[j]: r ^= ((Y[i] > y) != (Y[j] > y)) & (x < (X[j] - X[i])*(y - Y[i])/(Y[j] - Y[i]) + X[i])
    return r


def make_mesh(j, narc=40, hmax=None, grow=0.18):
    pts, c, up, lo, xt, L, yb = outline(j, narc); hmax = hmax or j.t/5
    harc = j.r*abs(np.radians(j.theta))/narc; tree = cKDTree(pts[3:3 + narc + 1])
    h = lambda q: np.minimum(hmax, 1.1*harc + grow*tree.query(q)[0])
    B = []                                                          # graded points on the outline
    for i in range(len(pts)):
        p, q = pts[i], pts[(i + 1) % len(pts)]; l = np.hypot(*(q - p))
        if 3 <= i < 3 + narc: B.append(p[None]); continue
        s = np.linspace(0, l, 2001); d = 1/h(p + s[:, None]/l*(q - p)); I = np.r_[0, np.cumsum((d[1:] + d[:-1])/2*np.diff(s))]
        n = max(1, int(np.ceil(I[-1]))); B.append(p + np.interp(np.arange(n)/n*I[-1], I, s)[:, None]/l*(q - p))
    B = np.vstack(B); bt = cKDTree(B); Q = []                       # graded interior points: quadtree
    lo_, hi_ = pts.min(0), pts.max(0); H = hmax; nx, ny = np.ceil((hi_ - lo_)/H).astype(int)
    C = lo_ + (np.stack(np.meshgrid(np.arange(nx), np.arange(ny)), -1).reshape(-1, 2) + .5)*H
    while len(C):
        sp = H > 1.15*h(C); Q.append(C[~sp]); C = C[sp]; H /= 2
        C = np.vstack([C + H/2*np.array(o) for o in ((1, 1), (1, -1), (-1, 1), (-1, -1))]) if len(C) else C
    Q = np.vstack(Q); Q = Q[inside(pts, Q)]; Q = Q[bt.query(Q)[0] > .6*h(Q)]
    area = lambda P, T: .5*((P[T[:, 1]] - P[T[:, 0]])[:, 0]*(P[T[:, 2]] - P[T[:, 0]])[:, 1] - (P[T[:, 1]] - P[T[:, 0]])[:, 1]*(P[T[:, 2]] - P[T[:, 0]])[:, 0])
    def tri(P):
        T = Delaunay(P).simplices; T = T[inside(pts, P[T].mean(1))]; A = area(P, T); return T[np.abs(A) > 1e-3*h(P[T].mean(1))**2]
    for _ in range(12):                                             # smoothing
        P = np.vstack([B, Q]); T = tri(P); E = np.vstack([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]); E = np.vstack([E, E[:, ::-1]])
        S = np.zeros_like(P); n = np.zeros(len(P)); np.add.at(S, E[:, 0], P[E[:, 1]]); np.add.at(n, E[:, 0], 1)
        Q = np.where(n[len(B):, None] > 0, S[len(B):]/np.maximum(n[len(B):, None], 1), Q); Q = Q[inside(pts, Q)]; Q = Q[bt.query(Q)[0] > .45*h(Q)]
    P = np.vstack([B, Q]); T = tri(P); u = np.unique(T); m = np.full(len(P), -1); m[u] = np.arange(len(u)); P, T = P[u], m[T]
    X, Y = pts.T; A0 = .5*abs((X*np.roll(Y, -1) - Y*np.roll(X, -1)).sum())
    if abs(np.abs(area(P, T)).sum()/A0 - 1) > 1e-6: raise RuntimeError('mesh does not fill the outline')
    P, T = P.T, T.T; m1 = MeshTri(P, T); m2 = MeshTri2.from_mesh(m1)
    # move the mid-side nodes of the toe arc on to the circle
    bf = m1.boundary_facets(); f = m1.facets[:, bf]
    onarc = lambda q: (np.abs(np.hypot(q[0] - c[0], q[1] - c[1]) - j.r) < 1e-6*max(j.r, 1)) & \
        (q[1] <= up[1] + 1e-9) & (q[0] <= lo[0] + 1e-9) & (q[0] >= up[0] - 1e-9)
    sel = bf[onarc(P[:, f[0]]) & onarc(P[:, f[1]])]
    D = m2.doflocs.copy(); X = D[:, m1.p.shape[1]:]
    fm = m1.p[:, m1.facets].mean(1)
    idx = {tuple(np.round(X[:, k], 9)): k for k in range(X.shape[1])}
    for k in sel:
        q = fm[:, k]; key = tuple(np.round(q, 9)); v = q - c
        D[:, m1.p.shape[1] + idx[key]] = c + v/np.hypot(*v)*j.r
    return MeshTri2(D, m2.t), dict(c=c, up=up, lo=lo, xt=xt, L=L, yb=yb)


def shape6(z):
    """6-node triangle: shape functions and derivatives, scikit-fem node order."""
    x, y = z; w = 1 - x - y
    N = np.array([w*(2*w - 1), x*(2*x - 1), y*(2*y - 1), 4*x*w, 4*x*y, 4*y*w])
    dN = np.array([[1 - 4*w, 1 - 4*w], [4*x - 1, 0], [0, 4*y - 1],
                   [4*(w - x), -4*x], [4*y, 4*x], [-4*y, 4*(w - y)]])
    return N, dN


class Result:
    def __init__(s, j, mesh, g, basis, u):
        s.j, s.mesh, s.g, s.basis, s.u = j, mesh, g, basis, u
        lam = E_MOD*NU/((1 + NU)*(1 - 2*NU)); mu = E_MOD/(2*(1 + NU))
        # nodal stresses: element gradients at the six nodes, averaged over elements
        e2 = ElementTriP2(); loc = e2.doflocs.T
        b = Basis(mesh, ElementVector(e2), quadrature=(loc, np.ones(6)))
        d = b.interpolate(u).grad; ex, ey = d[0, 0], d[1, 1]; ga = d[0, 1] + d[1, 0]
        tr = ex + ey
        sc = Basis(mesh, e2); ed = sc.element_dofs; N = sc.N; cnt = np.zeros(N)
        S = np.zeros((3, N))
        for k in range(6):
            np.add.at(cnt, ed[k], 1)
            for i, v in enumerate((lam*tr + 2*mu*ex, lam*tr + 2*mu*ey, mu*ga)):
                np.add.at(S[i], ed[k], v[:, k])
        s.S = S/cnt; s.xy = sc.doflocs; s.scal = sc
        s.s1 = 0.5*(s.S[0] + s.S[1]) + np.sqrt((0.5*(s.S[0] - s.S[1]))**2 + s.S[2]**2)

    def at(s, pts):
        """Maximum principal stress at points (2 x n), by inverting the curved-element map."""
        pts = np.atleast_2d(pts); V = np.zeros((3, pts.shape[1]))
        ed = s.scal.element_dofs; X = s.xy
        cen = X[:, ed[:3]].mean(1)
        for i, q in enumerate(pts.T):
            best = None
            for el in np.argsort(((cen.T - q)**2).sum(1))[:40]:
                xe = X[:, ed[:, el]]; z = np.array([1/3, 1/3])
                for _ in range(15):
                    N, dN = shape6(z); res = q - xe @ N
                    z = z + np.linalg.solve(xe @ dN, res)
                    if np.abs(res).max() < 1e-12: break
                out = max(-z.min(), z.sum() - 1, 0.0)
                if best is None or out < best[0]: best = (out, el, z)
                if out < 1e-9: break
            if best[0] > 1e-2: raise ValueError(f'point {q} is outside the model')
            V[:, i] = s.S[:, ed[:, best[1]]] @ shape6(best[2])[0]
        return 0.5*(V[0] + V[1]) + np.sqrt((0.5*(V[0] - V[1]))**2 + V[2]**2), V

    def arc(s):
        c, r = s.g['c'], s.j.r; x, y = s.xy
        k = np.where((np.abs(np.hypot(x - c[0], y - c[1]) - r) < 1e-5*max(r, 1)) &
                     (y <= s.g['up'][1] + 1e-7) & (x <= s.g['lo'][0] + 1e-7) & (x >= s.g['up'][0] - 1e-7))[0]
        return k[np.argsort(x[k])]

    def summary(s, depths=()):
        k = s.arc(); m = k[np.argmax(s.s1[k])]; c = s.g['c']
        pm = s.xy[:, m]; nm = (pm - c)/np.hypot(*(pm - c))          # into the material
        lo = s.g['lo']; nl = np.array([0.0, -1.0])
        out = dict(Kt=float(s.s1[m]), phi=float(np.degrees(np.arctan2(-nm[0], -nm[1]))),
                   Kt_toe=float(s.at(np.array([[lo[0]], [-1e-6]]))[0][0]))
        if len(depths):
            d = np.maximum(np.asarray(depths, float), 1e-5)
            out['path_max'] = s.at(pm[:, None] + nm[:, None]*d)[0]
            out['path_toe'] = s.at(lo[:, None] + nl[:, None]*d)[0]
        t, xt = s.j.t, s.g['xt']                                    # hot spot, from the sharp toe
        v = s.at(np.array([[xt + .4*t, xt + t], [-1e-6, -1e-6]]))[1][0]
        out['Khs'] = float(1.67*v[0] - 0.67*v[1])
        return out


def run(j, narc=40, **kw):
    mesh, g = make_mesh(j, narc, **kw)
    lam = E_MOD*NU/((1 + NU)*(1 - 2*NU)); mu = E_MOD/(2*(1 + NU))
    el = ElementVector(ElementTriP2()); basis = Basis(mesh, el, intorder=4)

    @BilinearForm
    def a(u, v, w):
        eu, ev = sym_grad(u), sym_grad(v)
        return lam*trace(eu)*trace(ev) + 2*mu*ddot(eu, ev)
    K = asm(a, basis)
    end = mesh.facets_satisfying(lambda x: np.abs(x[0] - g['L']) < 1e-9, boundaries_only=True)
    fb = FacetBasis(mesh, el, facets=end, intorder=4)

    @LinearForm
    def f(v, w):
        tr = 1.0 if j.load == 'axial' else 1.0 + 2*w.x[1]/j.t
        return tr*v[0]
    F = asm(f, fb)
    X = basis.doflocs; nd = np.arange(basis.N) % 2     # component of each dof
    dofs = basis.get_dofs(lambda x: np.abs(x[0]) < 1e-9).all('u^1')
    if j.sides == 2:
        if j.load == 'bending': raise ValueError('bending needs sides=1')
        dy = basis.get_dofs(lambda x: np.abs(x[1] - g['yb']) < 1e-9).all('u^2')
    else:
        dy = basis.get_dofs(lambda x: (np.abs(x[1] - g['yb']) < 1e-9) & (np.abs(x[0]) < 1e-9)).all('u^2')
        if len(dy) == 0:
            c = np.where((np.abs(X[0]) < 1e-9) & (np.abs(X[1] - g['yb']) < 1e-9))[0]; dy = c
    D = np.unique(np.concatenate([dofs, dy]))
    u = solve(*condense(K, F, D=D))
    return Result(j, mesh, g, basis, u)


def assess(p):
    """Entry point for the web page: dict of inputs in, dict of results out (plain lists, JSON safe)."""
    import time; t0 = time.time(); base = {k: p[k] for k in ('joint', 't', 's', 'H', 'lh', 'theta', 'h', 'sides', 'load') if k in p}
    for k, v in base.items():
        if k in ('t', 's', 'lh', 'theta', 'h', 'H') and not v > 0: raise ValueError(f'{k} must be positive')
    R = run(Joint(**base, r=float(p.get('r', 1.0)), e=float(p.get('e', 0.0)))); d = np.linspace(0, min(2.0, (.45 if R.j.sides == 2 else .9)*R.j.t), 41); o = R.summary(d)
    T = R.scal.element_dofs; six = np.hstack([T[[0, 3, 5]], T[[3, 1, 4]], T[[5, 4, 2]], T[[3, 4, 5]]])
    return dict(Khs=o['Khs'], Kn=o['Kt'], kw=o['Kt']/o['Khs'], depth=d.tolist(), path=o['path_max'].tolist(), x=R.xy[0].tolist(), y=R.xy[1].tolist(),
                s1=R.s1.tolist(), tri=six.T.ravel().tolist(), dofs=int(R.basis.N), seconds=round(time.time() - t0, 2))
