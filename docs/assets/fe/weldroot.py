"""2D plane-strain model of welded joints without full penetration: keyhole notch at the weld root.

Uses the joint description, the size function idea and the stress evaluation of weldfe.py. The unfused root face is a
slit with free faces and no thickness. A circular hole with the reference radius sits at its end, and the notch root
coincides with the end of the root gap (IIW recommendations, 3rd edition, Sect. 2.2.4.2 and Fig. 2.19).
Units: mm, MPa. The nominal stress range is 1 MPa, so stresses are factors.

kind = 'under'  : gap between the attachment and a continuous plate (transverse attachment, T-joint)
kind = 'across' : gap between the loaded plate and the cross plate (load-carrying cruciform joint)
kind = 'butt'   : gap in the middle of a butt weld
gap             : full length of the unfused root face
"""
import numpy as np
from scipy.spatial import Delaunay, cKDTree
from skfem import MeshTri, MeshTri2, Basis, FacetBasis, ElementTriP2, ElementVector, BilinearForm, LinearForm, asm, solve, condense
from skfem.helpers import ddot, sym_grad, trace
import weldfe
from weldfe import E_MOD, NU, Joint, Result, inside, outline

NTOE, NROOT = 40, 96                # elements on the toe arc and around the full root hole


def geometry(j, kind, gap, rr, ntoe=NTOE, nroot=NROOT):
    """Closed outline, arcs [(centre, radius, points)] and the slit as (points from the mouth to the hole) or None."""
    P, c, up, lo, xt, L, yb = outline(j, ntoe)
    a = gap/2; n = nroot; arcs = [(c, j.r, P[3:3 + ntoe + 1])]
    if a < 2.5*rr - 1e-9: raise ValueError('root gap too short for the reference radius')
    if kind == 'under':                                             # along y = 0, from the centre line outwards
        if a > j.s/2 + 1e-9: raise ValueError('root gap longer than the attachment thickness')
        cr = np.array([a - rr, 0.0]); w = np.linspace(np.pi, -np.pi, n + 1); mouth = np.zeros(2); at = len(P)
        tip = cr + [rr, 0]; new = lambda H: [mouth[None], H, mouth[None]]
    elif kind == 'across':                                          # along x = s/2, from the mid-plane upwards
        if a > -yb + 1e-9: raise ValueError('root gap longer than the plate thickness')
        x0 = j.s/2; cr = np.array([x0, yb + a - rr]); w = np.linspace(-np.pi/2, -5*np.pi/2, n + 1); mouth = np.array([x0, yb]); at = 1
        tip = cr + [0, rr]; new = lambda H: [mouth[None], H, mouth[None]]
    else:                                                           # butt: on the symmetry plane x = 0
        if a > -yb - rr + 1e-9: raise ValueError('root gap longer than the plate allows')
        cr = np.array([0.0, yb + a - rr]); w = np.linspace(np.pi/2, -np.pi/2, n//2 + 1); mouth = None; at = len(P)
        tip = cr + [0, rr]; new = lambda H: [H]
    H = cr[:, None] + rr*np.array([np.cos(w), np.sin(w)]); H = H.T
    if kind == 'butt': H[[0, -1], 0] = 0.0
    else: H[-1] = H[0]
    arcs.append((cr, rr, H)); Q = np.vstack([P[:at], *new(H), P[at:]])
    return Q, arcs, None if mouth is None else (mouth, H[0]), dict(c=c, up=up, lo=lo, xt=xt, L=L, yb=yb, cr=cr, tip=tip)


def make_mesh(j, kind, gap, rr, hmax=None, grow=0.18, **kw):
    P, arcs, slit, g = geometry(j, kind, gap, rr, **kw); hmax = hmax or j.t/5
    size = [(cKDTree(A), np.hypot(*(A[1] - A[0]))) for _, _, A in arcs]
    h = lambda q: np.minimum(hmax, np.min([1.1*e + grow*t.query(q)[0] for t, e in size], axis=0))
    key = lambda q: tuple(np.round(q, 9)); onarc = {key(q) for _, _, A in arcs for q in A}

    def divide(p, q):                                               # graded points from p to q, without q
        l = np.hypot(*(q - p)); s = np.linspace(0, l, 2001); d = 1/h(p + s[:, None]/l*(q - p))
        I = np.r_[0, np.cumsum((d[1:] + d[:-1])/2*np.diff(s))]; n = max(1, int(np.ceil(I[-1])))
        return p + np.interp(np.arange(n)/n*I[-1], I, s)[:, None]/l*(q - p)
    B, seen = [], set()
    line = np.vstack([divide(*slit), slit[1]]) if slit else np.zeros((0, 2))
    ends = {key(slit[0]), key(slit[1])} if slit else set()
    short = {frozenset((key(a), key(b))) for _, _, A in arcs for a, b in zip(A[:-1], A[1:])}
    B.append(line); seen |= {key(q) for q in line}
    for i in range(len(P)):
        p, q = P[i], P[(i + 1) % len(P)]; e = frozenset((key(p), key(q)))
        if e == ends or key(p) == key(q): continue
        for v in (p[None] if e in short else divide(p, q)):
            if key(v) not in seen: seen.add(key(v)); B.append(v[None])
    B = np.vstack(B); bt = cKDTree(B); Q = []                       # interior points: quadtree and smoothing, as in weldfe.py
    p0, p1 = P.min(0), P.max(0); H = hmax; nx, ny = np.ceil((p1 - p0)/H).astype(int)
    C = p0 + (np.stack(np.meshgrid(np.arange(nx), np.arange(ny)), -1).reshape(-1, 2) + .5)*H
    while len(C):
        big = H > 1.15*h(C); Q.append(C[~big]); C = C[big]; H /= 2
        C = np.vstack([C + H/2*np.array(o) for o in ((1, 1), (1, -1), (-1, 1), (-1, -1))]) if len(C) else C

    def clear(q):                                                   # keep the edges of the slit in the triangulation
        if not slit: return np.ones(len(q), bool)
        l = np.hypot(*(slit[1] - slit[0])); d = (slit[1] - slit[0])/l; v = q - slit[0]; a, b = v @ d, np.abs(v @ [-d[1], d[0]])
        return (a < -.1*l) | (a > l) | (b > .55*h(q))
    keep = lambda q, k: q[inside(P, q) & (bt.query(q)[0] > k*h(q)) & clear(q)]
    Q = keep(np.vstack(Q), .6)

    def area(X, T):
        u, v = X[T[:, 1]] - X[T[:, 0]], X[T[:, 2]] - X[T[:, 0]]; return .5*(u[:, 0]*v[:, 1] - u[:, 1]*v[:, 0])

    def tri(X):
        T = Delaunay(X).simplices; m = X[T].mean(1); T = T[inside(P, m)]; return T[np.abs(area(X, T)) > 1e-3*h(X[T].mean(1))**2]
    for _ in range(12):
        X = np.vstack([B, Q]); T = tri(X); E = np.vstack([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]); E = np.vstack([E, E[:, ::-1]])
        S = np.zeros_like(X); n = np.zeros(len(X)); np.add.at(S, E[:, 0], X[E[:, 1]]); np.add.at(n, E[:, 0], 1)
        Q = np.where(n[len(B):, None] > 0, S[len(B):]/np.maximum(n[len(B):, None], 1), Q); Q = keep(Q, .45)
    X = np.vstack([B, Q]); T = tri(X)
    x, y = P.T; A0 = .5*abs((x*np.roll(y, -1) - y*np.roll(x, -1)).sum())
    if abs(np.abs(area(X, T)).sum()/A0 - 1) > 1e-6: raise RuntimeError('mesh does not fill the outline')
    if slit:                                                        # open the slit: one set of nodes for each face
        m = len(line); E = {frozenset(e) for t in T[(T < m).sum(1) >= 2] for e in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0]))}
        if any(frozenset((i, i + 1)) not in E for i in range(m - 1)): raise RuntimeError('mesh does not follow the root gap')
        d = slit[1] - slit[0]; v = X[T].mean(1) - slit[0]; left = d[0]*v[:, 1] - d[1]*v[:, 0] > 0
        twin = np.arange(len(X)); twin[:m] = len(X) + np.arange(m); X = np.vstack([X, line]); T = np.where(left[:, None], twin[T], T)
    u = np.unique(T); m = np.full(len(X), -1); m[u] = np.arange(len(u)); X, T = X[u].T, m[T].T
    m1 = MeshTri(X, T); m2 = MeshTri2.from_mesh(m1)                 # mid-side nodes of the arcs on to the circles
    bf = m1.boundary_facets(); f = m1.facets[:, bf]; D = m2.doflocs.copy(); nv = m1.p.shape[1]
    fn = Basis(m1, ElementTriP2()).facet_dofs[0]
    ref = Basis(m1, ElementTriP2()).doflocs
    if not np.allclose(ref, D): raise RuntimeError('unexpected node order')
    on = np.array([[key(q) in onarc for q in m1.p[:, e].T] for e in f]).all(0); mid = m1.p[:, f].mean(1)
    for c, r, A in arcs:
        s = on & (np.abs(np.hypot(*(mid - c[:, None])) - r*np.cos(np.arcsin(np.hypot(*(A[1] - A[0]))/2/r))) < 1e-7)
        v = mid[:, s] - c[:, None]; D[:, fn[bf[s]]] = c[:, None] + v/np.hypot(*v)*r
    return MeshTri2(D, m2.t), g


def solve_joint(j, kind, gap, rr=1.0, **kw):
    """Same elements, material, load and supports as weldfe.run. The root face of a butt weld is free."""
    mesh, g = make_mesh(j, kind, gap, rr, **kw)
    lam = E_MOD*NU/((1 + NU)*(1 - 2*NU)); mu = E_MOD/(2*(1 + NU))
    el = ElementVector(ElementTriP2()); basis = Basis(mesh, el, intorder=4)
    K = asm(BilinearForm(lambda u, v, w: lam*trace(sym_grad(u))*trace(sym_grad(v)) + 2*mu*ddot(sym_grad(u), sym_grad(v))), basis)
    end = mesh.facets_satisfying(lambda x: np.abs(x[0] - g['L']) < 1e-9, boundaries_only=True)
    F = asm(LinearForm(lambda v, w: (1.0 if j.load == 'axial' else 1.0 + 2*w.x[1]/j.t)*v[0]), FacetBasis(mesh, el, facets=end, intorder=4))
    X = basis.doflocs; c = np.zeros(basis.N, int); c[basis.nodal_dofs[1]] = 1; c[basis.facet_dofs[1]] = 1; zero = lambda v: np.abs(v) < 1e-9
    free = X[1] < g['tip'][1] - 1e-9 if kind == 'butt' else np.zeros(basis.N, bool)
    ux = np.where((c == 0) & zero(X[0]) & ~free)[0]
    if j.sides == 2:
        if j.load == 'bending': raise ValueError('bending needs sides=1')
        uy = np.where((c == 1) & zero(X[1] - g['yb']))[0]
    else: uy = np.where((c == 1) & zero(X[1] - g['yb']) & zero(X[0]))[0]
    return Result(j, mesh, g, basis, solve(*condense(K, F, D=np.r_[ux, uy])))


def root(R, rr, depths):
    """Highest maximum principal stress on the root hole and the stress below that point."""
    c = R.g['cr']; k = np.where(np.abs(np.hypot(R.xy[0] - c[0], R.xy[1] - c[1]) - rr) < 1e-6)[0]
    m = k[np.argmax(R.s1[k])]; p = R.xy[:, m]; n = (p - c)/np.hypot(*(p - c)); d = np.maximum(depths, 1e-5); path = []
    for q in d:
        try: path.append(float(R.at((p + n*q)[:, None])[0][0]))
        except ValueError: break
    return dict(Kn=float(R.s1[m]), x=float(p[0]), y=float(p[1]), path=path)


def assess(p):
    """Entry point for the web page. The keys are those of weldfe.assess, plus kind, gap and the results of the root."""
    import time; t0 = time.time()
    if not p['gap'] > 0: return weldfe.assess({k: v for k, v in p.items() if k not in ('gap', 'kind')})
    base = {k: p[k] for k in ('joint', 't', 's', 'H', 'lh', 'theta', 'h', 'sides', 'load') if k in p}
    if any(not v > 0 for k, v in base.items() if k in ('t', 's', 'lh', 'theta', 'h', 'H')): raise ValueError('all dimensions must be positive')
    r = float(p.get('r', 1.0)); R = solve_joint(Joint(**base, r=r), p['kind'], float(p['gap']), r)
    d = np.linspace(0, min(2.0, (.45 if R.j.sides == 2 else .9)*R.j.t), 41); o = R.summary(d); q = root(R, r, d)
    T = R.scal.element_dofs; six = np.hstack([T[[0, 3, 5]], T[[3, 1, 4]], T[[5, 4, 2]], T[[3, 4, 5]]])
    return dict(Khs=o['Khs'], Kn=o['Kt'], kw=o['Kt']/o['Khs'], depth=d.tolist(), path=o['path_max'].tolist(), x=R.xy[0].tolist(), y=R.xy[1].tolist(),
                s1=R.s1.tolist(), tri=six.T.ravel().tolist(), root=q, dofs=int(R.basis.N), seconds=round(time.time() - t0, 2))
