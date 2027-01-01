"""Surface of the 3D model for the mesh view of the web page."""
import numpy as np


def surface(R):
    """Outer faces of the tetrahedra (corner nodes only) with the maximum principal stress at the corners."""
    T = R.ed[:4].T; F = np.vstack([T[:, [0, 1, 2]], T[:, [0, 1, 3]], T[:, [0, 2, 3]], T[:, [1, 2, 3]]])
    q = R.xyz.T; v = q[F]; out = v[:, 0] - q[np.r_[T[:, 3], T[:, 2], T[:, 1], T[:, 0]]]      # normals point out of the model
    c = np.einsum('ij,ij->i', np.linalg.cross(v[:, 1] - v[:, 0], v[:, 2] - v[:, 0]), out) < 0; F[c] = F[c][:, [0, 2, 1]]
    S = np.sort(F, axis=1); _, i, n = np.unique(S[:, 0]*R.N*R.N + S[:, 1]*R.N + S[:, 2], return_index=True, return_counts=True)
    F = F[i[n == 1]]; u, f = np.unique(F, return_inverse=True); q = R.xyz[:, u]
    return dict(x=q[0].round(3).tolist(), y=q[1].round(3).tolist(), z=q[2].round(3).tolist(), s1=R.s1[u].round(4).tolist(), tri=f.ravel().tolist())
