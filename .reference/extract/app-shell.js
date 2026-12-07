            : Array.isArray(a)
              ? ((l = this.BindingType.EntireArray),
                (this.resolvedProperty = a))
              : (this.propertyName = s);
        ((this.getValue = this.GetterByBindingType[l]),
          (this.setValue = this.SetterByBindingTypeAndVersioning[l][o]));
      }
      unbind() {
        ((this.node = null),
          (this.getValue = this._getValue_unbound),
          (this.setValue = this._setValue_unbound));
      }
    };
  ue.Composite = fl;
  ue.prototype.BindingType = {
    Direct: 0,
    EntireArray: 1,
    ArrayElement: 2,
    HasFromToArray: 3,
  };
  ue.prototype.Versioning = {
    None: 0,
    NeedsUpdate: 1,
    MatrixWorldNeedsUpdate: 2,
  };
  ue.prototype.GetterByBindingType = [
    ue.prototype._getValue_direct,
    ue.prototype._getValue_array,
    ue.prototype._getValue_arrayElement,
    ue.prototype._getValue_toArray,
  ];
  ue.prototype.SetterByBindingTypeAndVersioning = [
    [
      ue.prototype._setValue_direct,
      ue.prototype._setValue_direct_setNeedsUpdate,
      ue.prototype._setValue_direct_setMatrixWorldNeedsUpdate,
    ],
    [
      ue.prototype._setValue_array,
      ue.prototype._setValue_array_setNeedsUpdate,
      ue.prototype._setValue_array_setMatrixWorldNeedsUpdate,
    ],
    [
      ue.prototype._setValue_arrayElement,
      ue.prototype._setValue_arrayElement_setNeedsUpdate,
      ue.prototype._setValue_arrayElement_setMatrixWorldNeedsUpdate,
    ],
    [
      ue.prototype._setValue_fromArray,
      ue.prototype._setValue_fromArray_setNeedsUpdate,
      ue.prototype._setValue_fromArray_setMatrixWorldNeedsUpdate,
    ],
  ];
  var t0 = new Float32Array(1);
  typeof __THREE_DEVTOOLS__ < "u" &&
    __THREE_DEVTOOLS__.dispatchEvent(
      new CustomEvent("register", { detail: { revision: "170" } }),
    );
  typeof window < "u" &&
    (window.__THREE__
      ? console.warn("WARNING: Multiple instances of Three.js being imported.")
      : (window.__THREE__ = "170"));
  var vM =
      "varying vec3 vNormal;varying vec3 vPosition;void main(){vNormal=normalize(mat3(modelMatrix)*normal);vPosition=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(vPosition,1.);}",
    yM =
      "precision highp float;uniform float uTone;uniform float uScan;varying vec3 vNormal;varying vec3 vPosition;void main(){float diffuse=max(dot(normalize(vNormal),normalize(vec3(-.4,.8,1.3))),0.);float light=uTone*(.35+.65*diffuse);if(uScan>=0.)light+=.45*(1.-smoothstep(.015,.22,abs(vPosition.y-uScan)));gl_FragColor=vec4(vec3(light),1.);}",
    Iu = (i) => new Yt(i, i, i),
    xM = (Math.PI * 2) / 28;
  function Xi(i, t = 0.42, e = !1) {
    let n = new Ne().setFromPoints(i.map((r) => new N(...r))),
      s = new Zi({ color: Iu(t) });
    return e ? new Cr(n, s) : new Wi(n, s);
  }
  function Yr(i, t, e = 0.13, n = 0.15) {
    let s = new di(),
      r = -i / 2,
      a = -t / 2;
    (s.moveTo(r + e, a),
      s.lineTo(r + i - e, a),
      s.quadraticCurveTo(r + i, a, r + i, a + e),
      s.lineTo(r + i, a + t - e),
      s.quadraticCurveTo(r + i, a + t, r + i - e, a + t),
      s.lineTo(r + e, a + t),
      s.quadraticCurveTo(r, a + t, r, a + t - e),
      s.lineTo(r, a + e),
      s.quadraticCurveTo(r, a, r + e, a));
    let o = new Yi(s, {
      depth: n,
      bevelEnabled: !0,
      bevelSegments: 1,
      bevelSize: 0.035,
      bevelThickness: 0.035,
      steps: 1,
      curveSegments: 7,
    });
    return (o.translate(0, 0, -n / 2), o);
  }
  var Jr = class {
    constructor(t, e, n) {
      ((this.host = e),
        (this.options = n),
        (this.renderer = n.renderer),
        (this.mode = "cloud"),
        (this.alive = !0),
        (this.reduced = matchMedia("(prefers-reduced-motion: reduce)").matches),
        (this.auto = !this.reduced),
        (this.motionTime = 0),
        (this.lastTime = 0),
        (this.rotationY = 0),
        (this.yaw = this.targetYaw = 0.3),
        (this.pitch = this.targetPitch = 0.22),
        (this.distance = this.targetDistance = this.baseDistance = 13.2),
        (this.fade = 0),
        (this.fadeTarget = 0),
        (this.materials = new Map()),
        (this.scanUniform = { value: -1 }),
        (this.scanStart = -1),
        (this.packetPaths = []),
        (this.scene = new hi()),
        (this.scene.background = new Yt(0)),
        (this.camera = new De(32, 1, 0.1, 80)),
        (this.target = new Ze(1, 1, {
          minFilter: ve,
          magFilter: ve,
          depthBuffer: !0,
        })),
        (this.groups = {
          cloud: this.buildCloud(),
          team: this.buildTeam(),
          apps: this.buildApps(),
        }));
      for (let [s, r] of Object.entries(this.groups))
        ((r.visible = s === this.mode), this.scene.add(r));
      (this.resize(),
        t.addEventListener("webglcontextlost", (s) => {
          (s.preventDefault(), (this.alive = !1), n.onError?.());
        }),
        t.addEventListener("webglcontextrestored", () => location.reload()));
    }
    material(t) {
      return (
        this.materials.has(t) ||
          this.materials.set(
            t,
            new Fe({
              vertexShader: vM,
              fragmentShader: yM,
              uniforms: { uTone: { value: t }, uScan: this.scanUniform },
            }),
          ),
        this.materials.get(t)
      );
    }
    solid(t, e = 0.24, n = 0.62) {
      let s = new Ue(t, this.material(e));
      return (n && s.add(new Nr(new Br(t, 28), new Zi({ color: Iu(n) }))), s);
    }
    box(t, e, n, s, r, a, o, l = 0.2, c = 0.6) {
      let u = this.solid(new ci(r, a, o), l, c);
      return (u.position.set(e, n, s), t.add(u), u);
    }
    link(t, e, n = 0) {
      let s = new Ms(e.map((a) => new N(...a)));
      t.add(
        Xi(
          s.getPoints(44).map((a) => a.toArray()),
          0.34,
        ),
      );
      let r = this.solid(new ys(0.085), 0.95, 0);
      (t.add(r), this.packetPaths.push({ curve: s, packet: r, phase: n }));
    }
    buildCloud() {
      let t = new Se();
      t.name = "Cloud computer, closing laptop and phone";
      let e = new di();
      (e.moveTo(-1.8, 0),
        e.bezierCurveTo(-3, 0, -3, 1.6, -1.75, 1.7),
        e.bezierCurveTo(-1.9, 3.15, 0.6, 3.3, 0.9, 1.95),
        e.bezierCurveTo(2.25, 2.6, 3.2, 0.35, 1.8, 0),
        e.lineTo(-1.8, 0));
      let n = new Yi(e, {
        depth: 0.5,
        bevelEnabled: !0,
        bevelSegments: 2,
        bevelSize: 0.09,
        bevelThickness: 0.08,
        curveSegments: 14,
        steps: 1,
      });
      (n.translate(0, -0.8, -0.25),
        (this.cloudBody = this.solid(n, 0.21, 0.78)),
        this.cloudBody.position.set(0, 2.5, -0.75),
        t.add(this.cloudBody),
        (this.cloudCore = this.solid(new ys(0.42), 0.7, 0.8)),
        this.cloudCore.position.set(0, 2.6, -0.29),
        t.add(this.cloudCore),
        (this.laptop = new Se()),
        this.laptop.position.set(-3, -1.05, 1.35),
        (this.laptop.rotation.y = 0.1),
        t.add(this.laptop),
        this.box(this.laptop, 0, 0, 0, 3, 0.13, 1.85, 0.18, 0.76),
        this.box(this.laptop, 0, 0.083, 0.48, 0.65, 0.015, 0.33, 0.15, 0.43));
      for (let a = 0; a < 3; a++)
        this.laptop.add(
          Xi(
            [
              [-1.15, 0.085, -0.61 + a * 0.21],
              [1.15, 0.085, -0.61 + a * 0.21],
            ],
            0.34,
          ),
        );
      ((this.lid = new Se()),
        this.lid.position.set(0, 0.06, -0.85),
        this.laptop.add(this.lid));
      let s = this.solid(Yr(3, 1.85, 0.1, 0.13), 0.12, 0.85);
      ((s.position.y = 0.94),
        this.lid.add(s),
        this.box(this.lid, 0, 1, 0.087, 2.6, 1.45, 0.018, 0.065, 0.26));
      for (let a = 0; a < 3; a++)
        this.lid.add(
          Xi(
            [
              [-0.91, 0.63 + a * 0.28, 0.107],
              [0.63 - (a % 2) * 0.32, 0.63 + a * 0.28, 0.107],
            ],
            0.5,
          ),
        );
      let r = new Se();
      (r.position.set(3.1, 0.08, 1.1),
        (r.rotation.y = -0.12),
        (r.rotation.z = -0.075),
        t.add(r),
        r.add(this.solid(Yr(1.43, 2.65, 0.23, 0.2), 0.19, 0.9)),
        this.box(r, 0, 0.06, 0.13, 1.15, 2.1, 0.022, 0.075, 0.38),
        this.box(r, 0, 0.83, 0.16, 0.65, 0.15, 0.02, 0.6, 0));
      for (let a = 0; a < 3; a++)
        this.box(
          r,
          -0.05,
          0.38 - a * 0.38,
          0.16,
          0.82 - a * 0.1,
          0.1,
          0.02,
          0.4,
          0,
        );
      return (
        this.box(r, 0, -0.87, 0.16, 0.42, 0.09, 0.02, 0.72, 0),
        this.link(
          t,
          [
            [-2.1, 0.1, 0.7],
            [-2.5, 1, 0.2],
            [-1.1, 1.9, -0.5],
          ],
          0,
        ),
        this.link(
          t,
          [
            [3.05, 1.3, 0.9],
            [2.85, 2.4, 0.1],
            [1.7, 2.7, -0.5],
          ],
          0.4,
        ),
        t.add(
          Xi(
            [
              [-4.8, -1.35, 1.9],
              [4.35, -1.35, 1.9],
            ],
            0.12,
          ),
        ),
        t
      );
    }
    avatar(t, e, n, s) {
      let r = new Se();
      r.position.set(e, n, s);
      let a = this.solid(new xs(0.32, 16, 12), 0.63, 0);
      r.add(a);
      let o = this.solid(new xs(1, 16, 10), 0.31, 0);
      (o.scale.set(0.6, 0.38, 0.28), (o.position.y = -0.58), r.add(o));
      let l = [];
      for (let c = 0; c < 44; c++) {
        let u = (c / 44) * Math.PI * 2;
        l.push([Math.cos(u) * 0.86, -1.03, Math.sin(u) * 0.54]);
      }
      return (r.add(Xi(l, 0.29, !0)), t.add(r), r);
    }
    buildTeam() {
      let t = new Se();
      t.name = "Three collaborators, shared app and private workspace lock";
      let e = new Se();
      (e.position.set(0, 1.5, -0.65),
        t.add(e),
        e.add(this.solid(Yr(4.7, 3.1, 0.17, 0.2), 0.1, 0.82)),
        this.box(e, 0, 1.13, 0.15, 4.26, 0.43, 0.025, 0.22, 0));
      for (let r = 0; r < 3; r++)
        this.box(
          e,
          -1.45 + r * 1.42,
          0.02,
          0.15,
          1.02,
          1.28,
          0.025,
          0.17 + r * 0.05,
          0.39,
        );
      for (let r = 0; r < 3; r++)
        this.box(e, -1.4 + r * 1.4, -1.07, 0.17, 0.91, 0.17, 0.025, 0.45, 0);
      this.teamCursors = [];
      for (let r = 0; r < 2; r++) {
        let a = new di();
        (a.moveTo(0, 0.35),
          a.lineTo(0, -0.28),
          a.lineTo(0.23, -0.07),
          a.lineTo(0.41, -0.06),
          a.closePath());
        let o = this.solid(
          new Yi(a, { depth: 0.03, bevelEnabled: !1 }),
          0.9,
          0,
        );
        ((o.position.z = 0.25), e.add(o), this.teamCursors.push(o));
      }
      ((this.people = [
        this.avatar(t, -3.35, 0.45, 1.55),
        this.avatar(t, 3.35, 0.45, 1.55),
        this.avatar(t, 0, -0.85, 2.2),
      ]),
        this.link(
          t,
          [
            [-3.2, 0.65, 1.3],
            [-2.7, 1.8, 0.55],
            [-1.8, 2.2, -0.4],
          ],
          0.1,
        ),
        this.link(
          t,
          [
            [3.2, 0.65, 1.3],
            [2.7, 1.7, 0.55],
            [1.8, 2.2, -0.4],
          ],
          0.5,
        ),
        this.link(
          t,
          [
            [0, -0.55, 1.9],
            [0.2, 0.2, 0.55],
            [0, 0.3, -0.4],
          ],
          0.8,
        ));
      let n = new Se();
      (n.position.set(2, 3.36, -0.34),
        this.box(n, 0, 0, 0, 0.83, 0.67, 0.23, 0.45, 0.82));
      let s = this.solid(new kr(0.27, 0.075, 7, 24, Math.PI), 0.6, 0);
      return (
        (s.position.y = 0.33),
        n.add(s),
        this.box(n, 0, -0.01, 0.15, 0.1, 0.24, 0.018, 0.04, 0),
        t.add(n),
        t
      );
    }
    buildApps() {
      let t = new Se();
      t.name = "Production application and elastic serverless compute";
      let e = new Se();
      (e.position.set(0, 1.92, -0.45), t.add(e));
      for (let s = 2; s >= 0; s--) {
        let r = this.solid(
          Yr(5.15, 3.15, 0.13, 0.12),
          s === 0 ? 0.1 : 0.07,
          s === 0 ? 0.85 : 0.31,
        );
        (r.position.set(s * 0.22, s * 0.17, -s * 0.43), e.add(r));
      }
      this.box(e, 0, 1.17, 0.11, 4.73, 0.36, 0.027, 0.22, 0);
      for (let s = 0; s < 3; s++)
        this.box(e, -2.07 + s * 0.28, 1.17, 0.14, 0.09, 0.09, 0.02, 0.65, 0);
      this.appBars = [];
      for (let s = 0; s < 4; s++) {
        let r = this.box(
          e,
          -1.7 + s * 0.49,
          -0.12,
          0.14,
          0.27,
          0.72 + s * 0.19,
          0.04,
          0.35 + s * 0.09,
          0.31,
        );
        this.appBars.push(r);
      }
      for (let s = 0; s < 4; s++)
        this.box(
          e,
          1.2,
          0.55 - s * 0.4,
          0.14,
          1.45 - (s % 2) * 0.35,
          0.12,
          0.028,
          0.39,
          0,
        );
      (this.box(e, 1.1, -1.09, 0.14, 1.43, 0.3, 0.035, 0.59, 0),
        (this.cells = []));
      for (let s = 0; s < 5; s++) {
        let r = this.solid(new Or(0.48, 0.48, 0.32, 6), 0.27, 0.61);
        (r.position.set(-2.65 + s * 1.31, -1.12, 1.43 + (s % 2) * 0.17),
          t.add(r),
          this.cells.push(r));
        let a = r.position.x;
        this.link(
          t,
          [
            [a, -0.85, r.position.z],
            [a * 0.85, -0.2, 0.6],
            [a * 0.7, 0.5, -0.22],
          ],
          s * 0.19,
        );
      }
      let n = [];
      for (let s = 0; s < 64; s++) {
        let r = (s / 64) * Math.PI * 2;
        n.push([Math.cos(r) * 3.9, -1.37, Math.sin(r) * 1.3 + 0.8]);
      }
      return (t.add(Xi(n, 0.15, !0)), t);
    }
    resize() {
      let { width: t, height: e } = this.host.getBoundingClientRect();
      (this.target.setSize(t, e),
        (this.camera.aspect = t / e),
        this.camera.updateProjectionMatrix(),
        (this.baseDistance = t < 500 ? 14.3 : 13.2),
        this.hasZoomed || (this.targetDistance = this.baseDistance));
    }
    setMode(t) {
      !this.groups[t] ||
        (t === this.mode && !this.pendingMode) ||
        ((this.pendingMode = t),
        (this.transitionAt = performance.now()),
        (this.fadeTarget = 1),
        this.reduced && this.swapMode());
    }
    swapMode() {
      ((this.mode = this.pendingMode), (this.pendingMode = null));
      for (let [t, e] of Object.entries(this.groups))
        e.visible = t === this.mode;
      (this.reset(), (this.fadeTarget = 0));
    }
    zoom(t) {
      ((this.targetDistance = Math.max(
        8,
        Math.min(23, this.targetDistance + t * 0.65),
      )),
        (this.hasZoomed = !0));
    }
    reset() {
      ((this.targetYaw = 0.3),
        (this.targetPitch = 0.22),
        (this.targetDistance = this.baseDistance),
        (this.hasZoomed = !1));
    }
    startScan() {
      this.scanStart = performance.now();
    }
    draw(t) {
      if (!this.alive) return;
      let e = Math.min(0.12, this.lastTime ? (t - this.lastTime) / 1e3 : 0.016);
      ((this.lastTime = t), this.reduced || (this.motionTime += e));
      let n = this.motionTime;
      (this.pendingMode && t - this.transitionAt > 210 && this.swapMode(),
        this.auto && !this.reduced && (this.rotationY += e * xM));
      for (let l of Object.values(this.groups)) l.rotation.y = this.rotationY;
      let s = 1 - Math.exp(-e * 9);
      ((this.yaw += (this.targetYaw - this.yaw) * s),
        (this.pitch += (this.targetPitch - this.pitch) * s),
        (this.distance += (this.targetDistance - this.distance) * s),
        (this.fade += (this.fadeTarget - this.fade) * (1 - Math.exp(-e * 15))));
      let r = new N(0, this.mode === "cloud" ? 1.4 : 1.05, 0.25);
      (this.camera.position.set(
        Math.sin(this.yaw) * Math.cos(this.pitch) * this.distance,
        Math.sin(this.pitch) * this.distance + r.y,
        Math.cos(this.yaw) * Math.cos(this.pitch) * this.distance,
      ),
        this.camera.lookAt(r),
        (this.cloudBody.position.y = 2.5 + Math.sin(n * 0.63) * 0.08),
        (this.cloudCore.rotation.y = n * 0.7),
        (this.cloudCore.rotation.z = n * 0.25));
      let a = (n % 12) / 12,
        o = (1 - Math.cos(a * Math.PI * 2)) * 0.5;
      ((this.lid.rotation.x = 0.1 + Math.pow(o, 0.62) * 1.43),
        this.teamCursors.forEach((l, c) => {
          ((l.position.x = Math.sin(n * 0.5 + c * 2.5) * 1.25),
            (l.position.y = Math.cos(n * 0.62 + c * 2.2) * 0.54));
        }),
        this.people.forEach((l, c) => {
          l.position.y =
            (c === 2 ? -0.85 : 0.45) + Math.sin(n * 0.7 + c) * 0.06;
        }),
        this.appBars.forEach((l, c) => {
          l.scale.y = 0.84 + Math.sin(n * 0.65 + c * 0.8) * 0.16;
        }),
        this.cells.forEach((l, c) => {
          l.scale.y =
            0.7 + Math.pow((Math.sin(n * 1.7 - c * 1.25) + 1) * 0.5, 2) * 0.72;
        }));
      for (let { curve: l, packet: c, phase: u } of this.packetPaths)
        (c.position.copy(l.getPoint((n * 0.19 + u) % 1)), (c.rotation.y = n));
      if (this.scanStart >= 0) {
        let l = Math.min(1, (t - this.scanStart) / 3e3);
        ((this.scanUniform.value = -1.8 + l * 7),
          this.options.onScanProgress?.(l),
          l === 1 &&
            ((this.scanStart = -1),
            (this.scanUniform.value = -1),
            this.options.onScanComplete?.()));
      }
      (this.renderer.setRenderTarget(this.target),
        this.renderer.render(this.scene, this.camera));
    }
    get components() {
      return this.groups[this.mode].name;
    }
  };
  var ee = 12,
    ae = 18,
    _l = [
      "#000000",
      "#dedede",
      "#a8a8a8",
      "#ffffff",
      "#c4c4c4",
      "#000000",
      "#ededed",
      "#494949",
    ],
    RM =
      "\u2500\u2502\u250C\u2510\u2514\u2518\u251C\u2524\u252C\u2534\u253C\xB7\u2022\u2591\u2592\u2593\u2588\u258C\u2590\u2580\u2584\u25A0\u25A1\u2582\u2583\u2585\u2586\u2587\u25B2\u25BC\u25C0\u25B6\u25C6\u25C7\u2197\u2198\u2199\u2196\u2194\u2195\u2191\u2193\u2190\u2192\u21B3\u21B5\u21BA\u2315\u2316\u27F3\xB0\u221E\xD7\u2713\u2212\u2014\u2013\u2018\u2019\u201C\u201D\xA9\xAE",
    qr = Array.from({ length: 95 }, (i, t) =>
      String.fromCharCode(32 + t),
    ).concat([...RM]),
    Sl = new Map(qr.map((i, t) => [i, t])),
    bu =
      "varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}",
    _M = `
precision highp float;
uniform sampler2D uUI,uWorld,uGlyphs,uIntroLogo;
uniform vec2 uGrid,uSourceSize;
uniform vec4 uRect;
uniform vec3 uIntro;
uniform float uVisibility,uMosaic,uTime,uScan;
varying vec2 vUv;
float intensity(vec3 c){return dot(c,vec3(.299,.587,.114));}
void main(){
  vec2 cell=vec2(vUv.x,1.-vUv.y)*uGrid;
  vec3 ui=texture2D(uUI,vUv).rgb;
  vec3 outputColor=ui;
  if(uVisibility>.001&&cell.x>=uRect.x&&cell.x<uRect.x+uRect.z&&cell.y>=uRect.y&&cell.y<uRect.y+uRect.w){
    vec2 index=floor(cell)-uRect.xy;
    vec2 uv=(index+.5)/uRect.zw;uv.y=1.-uv.y;
    vec2 d=1./uSourceSize;
    vec3 s=texture2D(uWorld,uv).rgb;
    s=max(s,texture2D(uWorld,uv+vec2(d.x*3.,0.)).rgb);
    s=max(s,texture2D(uWorld,uv-vec2(d.x*3.,0.)).rgb);
    s=max(s,texture2D(uWorld,uv+vec2(0.,d.y*4.)).rgb);
    s=max(s,texture2D(uWorld,uv-vec2(0.,d.y*4.)).rgb);
    float luminance=clamp(pow(intensity(s)*2.25,.7),0.,1.);
    if(uScan>=0.&&intensity(s)>.008)luminance=min(1.,luminance+.45*(1.-smoothstep(0.,1.3,abs(cell.y-(uRect.y+uScan*uRect.w)))));
    float glyphIndex=floor(luminance*15.99);
    vec2 within=fract(cell);
    float glyph=texture2D(uGlyphs,vec2((glyphIndex+within.x)/16.,1.-within.y)).r;
    float mosaic=step(.1,luminance)*(.35+.65*step(.5,luminance));
    mosaic*=step(.1,within.x)*step(within.x,.9)*step(.05,within.y)*step(within.y,.95);
    float ink=mix(glyph,mosaic,uMosaic);
    vec3 projected=vec3(.91)*ink*(.28+luminance*.85);
    // Every visible 3D sample occupies precisely one terminal cell.
    outputColor=max(ui,projected*uVisibility);
  }
  if(uIntro.z>0.){
    // Only add the logo ink. The background's circular clearance and density
    // falloff already exist in the character grid, not in a shader overlay.
    vec2 logoUV=(cell-uIntro.xy)/vec2(10.,7.);
    if(logoUV.x>=0.&&logoUV.x<=1.&&logoUV.y>=0.&&logoUV.y<=1.){
      vec3 mark=texture2D(uIntroLogo,vec2(logoUV.x,1.-logoUV.y)).rgb;
      outputColor=max(outputColor,mark*uIntro.z);
    }
  }
  gl_FragColor=vec4(outputColor,1.);
}`,
    SM = `
precision highp float;
uniform sampler2D uTerminal;
uniform vec3 uPhosphor,uBleed,uHaze;
uniform vec2 uResolution,uPointer;
uniform float uTime,uCurvature,uGlow,uGain,uCRT,uBoot;
varying vec2 vUv;
vec3 sampleScreen(vec2 uv){if(uv.x<0.||uv.x>1.||uv.y<0.||uv.y>1.)return vec3(0.);return textureLod(uTerminal,uv,0.).rgb;}
// The terminal target keeps a mip chain, so every level is a cheaper, wider
// blur of the same frame. Five taps per level round off the box filter.
float bloom(vec2 uv,float lod,vec2 texel){
  vec2 o=texel*exp2(lod)*.8;
  float s=textureLod(uTerminal,uv,lod).r*.4;
  s+=textureLod(uTerminal,uv+o,lod).r*.15;
  s+=textureLod(uTerminal,uv-o,lod).r*.15;
  s+=textureLod(uTerminal,uv+vec2(o.x,-o.y),lod).r*.15;
  s+=textureLod(uTerminal,uv+vec2(-o.x,o.y),lod).r*.15;
  return s;
}
// Rolls channels off above .8 instead of clipping them, so two bright levels
// driven past full scale (a label on a lit bar) stay distinguishable.
vec3 shoulder(vec3 x){return mix(x,.8+.2*(1.-exp(-(x-.8)/.2)),step(.8,x));}
void main(){
  vec2 p=vUv*2.-1.;
  vec2 lens=p;
  lens.x*=1.+p.y*p.y*uCurvature;
  lens.y*=1.+p.x*p.x*uCurvature*.72;
  lens+=uPointer*.009*(1.-min(dot(p,p)*.45,1.));
  vec2 uv=lens*.5+.5;
  vec2 texel=1./vec2(textureSize(uTerminal,0));
  vec3 c=sampleScreen(uv);
  // Phosphor as a film camera saw it (halation): a slightly defocused core
  // driven past full scale, so its strongest channels saturate and it reads
  // hotter (orange burns yellow). The film smears the bloom sideways: a bleed
  // lands a little right of what emits it and stays on top of it, and a haze
  // drifts well to the left across the black glass. Each phosphor carries its
  // own pair (orange bleeds red into a violet haze, green into teal, ...).
  vec2 bleedShift=vec2(texel.x*5.,0.);
  vec2 hazeShift=vec2(texel.x*44.,0.);
  float soft=textureLod(uTerminal,uv,1.).r;
  float near=bloom(uv-bleedShift,2.,texel);
  float mid=bloom(uv-bleedShift,3.5,texel);
  float far=bloom(uv+hazeShift,5.,texel);
  float core=mix(c.r,soft,.2*min(uGlow,1.));
  vec3 bleed=near*mix(uPhosphor,uBleed,.5)*.38+mid*uBleed*.72;
  vec3 haze=far*uHaze*.6;
  c=core*uPhosphor*(1.+.3*uGlow);
  c+=bleed*uGlow*(1.-smoothstep(0.,.8,core)*.2);
  c+=haze*uGlow*(1.-smoothstep(0.,.8,core)*.9);
  c=shoulder(c);
  // Interlaced raster: the beam draws lines about two texels tall (never under
  // 2.6 device pixels, which would alias), and each field, 30 per second,
  // repaints every other line, so the line it left last field has dimmed.
  // Reduced motion freezes uTime and with it a single field.
  float lineY=uv.y*min(.5/texel.y,uResolution.y/2.6);
  float field=mod(floor(uTime*30.),2.);
  float stale=mod(floor(lineY)+field,2.);
  float beam=sin(fract(lineY)*3.14159265);
  float scan=(1.-uCRT*(.2*(1.-beam)+.24*stale))*(1.+.19*uCRT);
  float grain=fract(sin(dot(floor(uv*uResolution),vec2(12.9898,78.233))+floor(uTime*12.))*43758.5453);
  c*=scan;
  c*=1.+(grain-.5)*.04*uCRT;
  float edge=clamp((1.-pow(abs(lens.x),7.))*(1.-pow(abs(lens.y),7.)),0.,1.);
  c*=pow(edge,.27)*uGain;
  float aperture=smoothstep(0.,.035,uBoot-abs(vUv.y-.5)*2.);
  c*=aperture;
  if(uv.x<0.||uv.x>1.||uv.y<0.||uv.y>1.)c=vec3(0.);
  gl_FragColor=vec4(c,1.);
}`,
    _s = class {
      constructor(t, e) {
        ((this.cols = t),
          (this.rows = e),
          (this.canvas = document.createElement("canvas")),
          (this.canvas.width = t * ee),
          (this.canvas.height = e * ae),
          (this.ctx = this.canvas.getContext("2d", { alpha: !1 })),
          (this.current = new Uint32Array(t * e)),
          (this.previous = new Uint32Array(t * e).fill(4294967295)),
          (this.atlases = _l.map((n) => this.atlas(n))),
          (this.texture = new ms(this.canvas)),
          (this.texture.minFilter = ve),
          (this.texture.magFilter = ve),
          (this.texture.generateMipmaps = !1),
          this.clear());
      }
      atlas(t) {
        let e = document.createElement("canvas");
        ((e.width = qr.length * ee), (e.height = ae));
        let n = e.getContext("2d");
        return (
          (n.fillStyle = t),
          (n.textAlign = "center"),
          (n.textBaseline = "middle"),
          (n.font = "24px Terminal, monospace"),
          qr.forEach((s, r) => {
            let a = r * ee;
            if (s === "\u2588") n.fillRect(a, 0, ee, ae);
            else if (s === "\u2580") n.fillRect(a, 0, ee, ae / 2);
            else if (s === "\u2584") n.fillRect(a, ae / 2, ee, ae / 2);
            else if (s === "\u258C") n.fillRect(a, 0, ee / 2, ae);
            else if (s === "\u2590") n.fillRect(a + ee / 2, 0, ee / 2, ae);
            else if (s === "\u2500") n.fillRect(a, ae * 0.51, ee, 1);
            else if (s === "\u2502") n.fillRect(a + ee / 2, 0, 1, ae);
            else if ("\u2591\u2592\u2593".includes(s)) {
              let o = s === "\u2591" ? 1 : s === "\u2592" ? 2 : 3;
              for (let l = 0; l < ae; l += 2)
                for (let c = 0; c < ee; c += 2)
                  (c / 2 + l / 2) % 4 < o && n.fillRect(a + c, l, 1.25, 1.25);
            } else n.fillText(s, a + ee / 2, ae * 0.48);
          }),
          e
        );
      }
      clear() {
        this.current.fill(0);
      }
      toLines() {
        return Array.from({ length: this.rows }, (t, e) =>
          Array.from(
            { length: this.cols },
            (n, s) => qr[this.current[e * this.cols + s] & 1023] || " ",
          ).join(""),
        );
      }
      put(t, e, n, s = 1, r = 0) {
        if (t < 0 || e < 0 || t >= this.cols || e >= this.rows) return;
        let a = Sl.get(n) ?? Sl.get("?");
        this.current[e * this.cols + t] = a | (s << 10) | (r << 14);
      }
      text(t, e, n, s = 1, r = 0, a = 1 / 0) {
        [...String(n)]
          .slice(0, a)
          .forEach((o, l) => this.put(t + l, e, o, s, r));
      }
      fill(t, e, n, s, r = " ", a = 1, o = 0) {
        for (let l = 0; l < s; l++)
          for (let c = 0; c < n; c++) this.put(t + c, e + l, r, a, o);
      }
      rule(t, e, n, s = 2, r = "\u2500") {
        this.fill(t, e, n, 1, r, s);
      }
      box(t, e, n, s, r = 2, a = 0) {
        (this.fill(t, e, n, s, " ", r, a),
          this.rule(t + 1, e, n - 2, r),
          this.rule(t + 1, e + s - 1, n - 2, r));
        for (let o = 1; o < s - 1; o++)
          (this.put(t, e + o, "\u2502", r, a),
            this.put(t + n - 1, e + o, "\u2502", r, a));
        (this.put(t, e, "\u250C", r, a),
          this.put(t + n - 1, e, "\u2510", r, a),
          this.put(t, e + s - 1, "\u2514", r, a),
          this.put(t + n - 1, e + s - 1, "\u2518", r, a));
      }
      flush(t = 1, e = !1) {
        let n = !1,
          s = t < 1 ? Math.floor(this.current.length * t) : this.current.length;
        for (let r = 0; r < this.current.length; r++) {
          let a = r < s ? this.current[r] : 0;
          if (e && t < 1) {
            let d = r % this.cols,
              p = Math.floor(r / this.cols),
              g = (d / this.cols - 0.5) * 2,
              E = (p / this.rows - 0.45) * 1.7,
              m =
                Math.hypot(g, E) * 0.47 +
                (p / this.rows) * 0.12 +
                (((d * 17 + p * 31) % 29) / 29) * 0.13;
            ((a = t > m ? this.current[r] : 0),
              a && t - m < 0.075 && (a = Sl.get("\u2592") | 2048));
          }
          if (this.previous[r] === a) continue;
          ((n = !0), (this.previous[r] = a));
          let o = a & 1023,
            l = (a >> 10) & 15,
            c = (a >> 14) & 15,
            u = (r % this.cols) * ee,
            h = Math.floor(r / this.cols) * ae;
          ((this.ctx.fillStyle = _l[c] || _l[0]),
            this.ctx.fillRect(u, h, ee, ae),
            o !== 0 &&
              this.ctx.drawImage(
                this.atlases[l] || this.atlases[1],
                o * ee,
                0,
                ee,
                ae,
                u,
                h,
                ee,
                ae,
              ));
        }
        return (n && (this.texture.needsUpdate = !0), n);
      }
      dispose() {
        this.texture.dispose();
      }
    };
  function AM() {
    let i = " .,:;-=+*ox%#@MW",
      t = document.createElement("canvas");
    ((t.width = ee * 16), (t.height = ae));
    let e = t.getContext("2d");
    ((e.fillStyle = "#000"),
      e.fillRect(0, 0, t.width, t.height),
      (e.fillStyle = "#fff"),
      (e.font = "24px Terminal,monospace"),
      (e.textAlign = "center"),
      (e.textBaseline = "middle"));
    for (let s = 0; s < 16; s++) e.fillText(i[s], s * ee + ee / 2, ae * 0.48);
    let n = new ms(t);
    return (
      (n.minFilter = ve),
      (n.magFilter = ve),
      (n.generateMipmaps = !1),
      n
    );
  }
  var jr = class {
    constructor(
      t,
      {
        cols: e,
        rows: n,
        worldRect: s,
        introMark: r,
        onScanProgress: a,
        onScanComplete: o,
        onError: l,
      },
    ) {
      ((this.canvas = t),
        (this.grid = new _s(e, n)),
        (this.rect = s),
        (this.pointer = new ct()),
        (this.targetPointer = new ct()),
        (this.curvature = 0.11),
        (this.glow = 0.9),
        (this.gain = 1),
        (this.crt = 1),
        (this.visibility = 0),
        (this.worldVisibility = 0),
        (this.mosaic = 0),
        (this.targetMosaic = 0),
        (this.boot = 0),
        (this.started = performance.now()),
        (this.reduced = matchMedia("(prefers-reduced-motion: reduce)").matches),
        (this.color = new N(1, 0.55, 0.2)),
        (this.targetColor = this.color.clone()),
        (this.bleed = new N(1, 0.12, 0.11)),
        (this.targetBleed = this.bleed.clone()),
        (this.haze = new N(0.21, 0.085, 0.7)),
        (this.targetHaze = this.haze.clone()),
        (this.renderer = new br({
          canvas: t,
          antialias: !1,
          alpha: !1,
          powerPreference: "high-performance",
        })),
        (this.renderer.outputColorSpace = Zn));
      let c = {
        getBoundingClientRect: () => ({
          width: this.rect.w * ee,
          height: this.rect.h * ae,
        }),
      };
      ((this.world = new Jr(t, c, {
        renderer: this.renderer,
        onScanProgress: a,
        onScanComplete: o,
        onError: l,
      })),
        (this.introLogo = new _s(10, 7)),
        r?.draw(this.introLogo, 0, 0, 0, !0),
        this.introLogo.flush(),
        (this.target = new Ze(e * ee, n * ae, {
          minFilter: ri,
          magFilter: ve,
          generateMipmaps: !0,
          depthBuffer: !1,
        })),
        (this.compositeUniforms = {
          uUI: { value: this.grid.texture },
          uWorld: { value: this.world.target.texture },
          uGlyphs: { value: AM() },
          uIntroLogo: { value: this.introLogo.texture },
          uIntro: { value: new N() },
          uGrid: { value: new ct(e, n) },
          uSourceSize: { value: new ct(s.w * ee, s.h * ae) },
          uRect: { value: new de(s.x, s.y, s.w, s.h) },
          uVisibility: { value: 1 },
          uMosaic: { value: 0 },
          uTime: { value: 0 },
          uScan: { value: 0 },
        }),
        (this.compositeScene = new hi()),
        (this.camera = new ps(-1, 1, 1, -1, 0, 1)),
        this.compositeScene.add(
          new Ue(
            new ui(2, 2),
            new Fe({
              vertexShader: bu,
              fragmentShader: _M,
              uniforms: this.compositeUniforms,
              depthTest: !1,
              depthWrite: !1,
            }),
          ),
        ),
        (this.glassUniforms = {
          uTerminal: { value: this.target.texture },
          uPhosphor: { value: this.color },
          uBleed: { value: this.bleed },
          uHaze: { value: this.haze },
          uResolution: { value: new ct(e * ee, n * ae) },
          uPointer: { value: this.pointer },
          uTime: { value: 0 },
          uCurvature: { value: this.curvature },
          uGlow: { value: this.glow },
          uGain: { value: 1 },
          uCRT: { value: 1 },
          uBoot: { value: 0 },
        }),
        (this.glassScene = new hi()),
        this.glassScene.add(
          new Ue(
            new ui(2, 2),
            new Fe({
              vertexShader: bu,
              fragmentShader: SM,
              uniforms: this.glassUniforms,
              depthTest: !1,
              depthWrite: !1,
            }),
          ),
        ),
        this.resizeCanvas());
    }
    resizeCanvas() {
      let t = innerWidth < 650 ? 8 : 30,
        e = Math.min(
          (innerWidth - t) / (this.grid.cols * ee),
          (innerHeight - t) / (this.grid.rows * ae),
          1.72,
        );
      ((this.displayWidth = Math.floor(this.grid.cols * ee * e)),
        (this.displayHeight = Math.floor(this.grid.rows * ae * e)),
        (this.canvas.style.width = `${this.displayWidth}px`),
        (this.canvas.style.height = `${this.displayHeight}px`),
        this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.6)),
        this.renderer.setSize(this.displayWidth, this.displayHeight, !1),
        this.glassUniforms.uResolution.value.set(
          this.displayWidth * Math.min(devicePixelRatio || 1, 1.6),
          this.displayHeight * Math.min(devicePixelRatio || 1, 1.6),
        ));
    }
    reflow(t, e, n) {
      ((this.rect = n),
        this.grid.dispose(),
        (this.grid = new _s(t, e)),
        (this.compositeUniforms.uUI.value = this.grid.texture),
        this.compositeUniforms.uGrid.value.set(t, e),
        this.compositeUniforms.uRect.value.set(n.x, n.y, n.w, n.h),
        this.compositeUniforms.uSourceSize.value.set(n.w * ee, n.h * ae),
        this.target.setSize(t * ee, e * ae),
        this.world.resize(),
        this.resizeCanvas());
    }
    setColor(t, e = !1) {
      (this.targetColor.set(...t.rgb),
        this.targetBleed.set(...t.bleed),
        this.targetHaze.set(...t.haze),
        (e || this.reduced) &&
          (this.color.copy(this.targetColor),
          this.bleed.copy(this.targetBleed),
          this.haze.copy(this.targetHaze)));
    }
    setIntro(t) {
      let e = t;
      this.compositeUniforms.uIntro.value.set(
        e?.x || 0,
        e?.y || 0,
        e?.opacity || 0,
      );
    }
    locate(t, e) {
      let n = this.canvas.getBoundingClientRect(),
        s = (t - n.left) / n.width,
        r = 1 - (e - n.top) / n.height,
        a = s * 2 - 1,
        o = r * 2 - 1,
        l = a * (1 + o * o * this.curvature),
        c = o * (1 + a * a * this.curvature * 0.72),
        u = 1 - Math.min((a * a + o * o) * 0.45, 1);
      return (
        (l += this.pointer.x * 0.009 * u),
        (c += this.pointer.y * 0.009 * u),
        {
          x: (l * 0.5 + 0.5) * this.grid.cols,
          y: (1 - (c * 0.5 + 0.5)) * this.grid.rows,
          u: s * 2 - 1,
          v: r * 2 - 1,
        }
      );
    }
    draw(t, e) {
      ((this.worldVisibility > 0.001 || this.visibility > 0.005) &&
        this.world.draw(t),
        this.pointer.lerp(this.targetPointer, 1 - Math.exp(-e * 4)),
        (this.visibility +=
          (this.worldVisibility - this.visibility) * (1 - Math.exp(-e * 12))),
        (this.mosaic +=
          (this.targetMosaic - this.mosaic) * (1 - Math.exp(-e * 7))),
        this.color.lerp(this.targetColor, 1 - Math.exp(-e * 8)),
        this.bleed.lerp(this.targetBleed, 1 - Math.exp(-e * 8)),
        this.haze.lerp(this.targetHaze, 1 - Math.exp(-e * 8)),
        (this.compositeUniforms.uVisibility.value =
          this.visibility * (1 - this.world.fade)),
        (this.compositeUniforms.uMosaic.value = this.mosaic),
        (this.compositeUniforms.uTime.value = t * 0.001),
        this.renderer.setRenderTarget(this.target),
        this.renderer.render(this.compositeScene, this.camera));
      let n = this.glassUniforms;
      ((n.uTime.value = this.reduced ? 0 : t * 0.001),
        (n.uCurvature.value = this.curvature),
        (n.uGlow.value = this.glow),
        (n.uGain.value = this.gain),
        (n.uCRT.value = this.crt),
        (n.uBoot.value = this.boot),
        this.renderer.setRenderTarget(null),
        this.renderer.render(this.glassScene, this.camera));
    }
  };
  var Xr = class {
    constructor() {
      ((this.ctx = null),
        (this.active = !1),
        (this.nodes = []),
        (this.frequency = 89.4));
    }
    async toggle() {
      if (!this.ctx) {
        let t = window.AudioContext || window.webkitAudioContext;
        if (!t) throw new Error("Audio unavailable");
        this.ctx = new t();
        let e = this.ctx;
        ((this.master = e.createGain()),
          (this.master.gain.value = 0),
          this.master.connect(e.destination));
        let n = e.createBiquadFilter();
        ((n.type = "lowpass"),
          (n.frequency.value = 680),
          (n.Q.value = 0.3),
          n.connect(this.master));
        for (let [h, d, p] of [
          [55, 0.05, -7],
          [82.4069, 0.025, 4],
          [110, 0.018, 7],
          [164.8138, 0.009, -4],
        ]) {
          let g = e.createOscillator(),
            E = e.createGain();
          ((g.type = "sine"),
            (g.frequency.value = h),
            (g.detune.value = p),
            (E.gain.value = d),
            g.connect(E),
            E.connect(n),
            g.start(),
            this.nodes.push(g));
        }
        let s = e.createBuffer(1, e.sampleRate * 4, e.sampleRate),
          r = s.getChannelData(0),
          a = 0;
        for (let h = 0; h < r.length; h++) {
          let d = Math.random() * 2 - 1;
          ((a = (a + 0.02 * d) / 1.02), (r[h] = a * 3.5));
        }
        let o = e.createBufferSource();
        ((o.buffer = s),
          (o.loop = !0),
          (this.noiseFilter = e.createBiquadFilter()),
          (this.noiseFilter.type = "bandpass"),
          (this.noiseFilter.frequency.value = 1600),
          (this.noiseFilter.Q.value = 0.5));
        let l = e.createGain();
        ((l.gain.value = 0.027),
          o.connect(this.noiseFilter),
          this.noiseFilter.connect(l),
          l.connect(this.master),
          o.start(),
          this.nodes.push(o));
        let c = e.createOscillator(),
          u = e.createGain();
        ((c.frequency.value = 0.085),
          (u.gain.value = 200),
          c.connect(u),
          u.connect(n.frequency),
          c.start(),
          this.nodes.push(c));
      }
      return (
        await this.ctx.resume(),
        (this.active = !this.active),
        this.master.gain.cancelScheduledValues(this.ctx.currentTime),
        this.master.gain.setTargetAtTime(
          this.active ? 0.7 : 0,
          this.ctx.currentTime,
          0.35,
        ),
        this.active
      );
    }
    setFrequency(t) {
      ((this.frequency = t),
        this.ctx &&
          this.noiseFilter &&
          this.noiseFilter.frequency.setTargetAtTime(
            400 + (t - 76) * 80,
            this.ctx.currentTime,
            0.2,
          ));
    }
    tick(t = "tap") {
      if (!this.active || !this.ctx) return;
      let e = this.ctx,
        n = e.createOscillator(),
        s = e.createGain();
      ((n.type = "sine"),
        n.frequency.setValueAtTime(t === "scan" ? 220 : 560, e.currentTime),
        n.frequency.exponentialRampToValueAtTime(
          t === "scan" ? 880 : 360,
          e.currentTime + 0.12,
        ),
        s.gain.setValueAtTime(0.009, e.currentTime),
        s.gain.exponentialRampToValueAtTime(1e-4, e.currentTime + 0.13),
        n.connect(s),
        s.connect(this.master),
        n.start(),
        n.stop(e.currentTime + 0.15));
    }
  };
  var Ss = {
      home: "/",
      start: "https://console.ardor.cloud/",
      pricing: "/pricing",
      download: "/download",
    },
    In = [
      {
        id: "purple",
        label: "PURPLE",
        rgb: [0.735, 0.58, 1],
        bleed: [0.85, 0.18, 0.95],
        haze: [0.1, 0.14, 0.8],
      },
      {
        id: "pink",
        label: "PINK",
        rgb: [1, 0.57, 0.79],
        bleed: [1, 0.14, 0.45],
        haze: [0.42, 0.1, 0.8],
      },
      {
        id: "orange",
        label: "ORANGE",
        rgb: [1, 0.55, 0.2],
        bleed: [1, 0.12, 0.11],
        haze: [0.21, 0.085, 0.7],
      },
      {
        id: "blue",
        label: "BLUE",
        rgb: [0.43, 0.72, 1],
        bleed: [0.12, 0.38, 1],
        haze: [0.34, 0.1, 0.78],
      },
      {
        id: "white",
        label: "WHITE",
        rgb: [1, 1, 1],
        bleed: [0.32, 0.42, 0.95],
        haze: [0.1, 0.16, 0.6],
      },
      {
        id: "green",
        label: "GREEN",
        rgb: [0.2, 1, 0.2],
        bleed: [0, 0.5, 0.22],
        haze: [0, 0.36, 0.6],
      },
      {
        id: "amber",
        label: "AMBER",
        rgb: [1, 0.69, 0],
        bleed: [1, 0.36, 0.02],
        haze: [0.6, 0.07, 0.24],
      },
      {
        id: "cyan",
        label: "CYAN",
        rgb: [0.33, 1, 1],
        bleed: [0, 0.38, 0.92],
        haze: [0.56, 0.1, 0.66],
      },
    ],
    Ae = {
      cloud: {
        number: "01",
        slug: "anywhere",
        name: "ALWAYS IN THE CLOUD",
        menu: "1 ALWAYS ON",
        field: "CLOSE YOUR LAPTOP. YOUR AGENT KEEPS WORKING.",
        shortField: "YOUR CLOUD COMPUTER NEVER LEAVES.",
        projection: "PHONE <-> CLOUD <-> LAPTOP",
        mobileProjection: "PHONE -> CLOUD",
        category: "people",
        lines: [
          "CLOSE YOUR LAPTOP. YOUR AGENT KEEPS WORKING.",
          "START THE NEXT TASK FROM YOUR PHONE.",
        ],
        mobile: [
          "CLOSE YOUR LAPTOP. WORK GOES ON.",
          "START ANY TASK FROM YOUR PHONE.",
        ],
        story: {
          id: "usp-cloud",
          title: "CLOSE YOUR LAPTOP. KEEP GOING.",
          tag: "01 / YOUR OWN CLOUD COMPUTER",
          body: `You do not have to worry about closing your laptop. Ardor keeps working on its own computer in the cloud.

Kick things off from your phone anytime. Start a new task wherever you are, without keeping your laptop half-open all day.

Your agent runs in the cloud. Your laptop and phone are simply ways to reach it.`,
        },
      },
      team: {
        number: "02",
        slug: "together",
        name: "BUILD TOGETHER",
        menu: "2 BUILD TOGETHER",
        field: "VIBE-CODE TOGETHER. SHARE INSIDE YOUR COMPANY.",
        shortField: "YOUR TEAM. PRIVATE BY DEFAULT.",
        projection: "PEOPLE -> PRIVATE WORKSPACE",
        mobileProjection: "PEOPLE -> WORKSPACE",
        category: "teams",
        lines: [
          "VIBE-CODE TOGETHER. KEEP TEAM AUTOMATIONS PRIVATE.",
          "ONE PROPOSAL WORKFLOW. READY FOR THE WHOLE TEAM.",
        ],
        mobile: [
          "BUILD APPS TOGETHER, LIVE.",
          "PRIVATE AUTOMATIONS. SHARED TEAM.",
        ],
        story: {
          id: "usp-team",
          title: "BUILD ONCE. USE IT TOGETHER.",
          tag: "02 / PRIVATE TEAM WORKSPACE",
          body: `Vibe-code simple apps with other people at the same time. Share automations inside your team: private to your company, not public.

Say your team figures out how to generate commercial proposals. Everyone can use that workflow.

Nobody has to set up a project on their own computer, install GitHub tooling or repeat the technical setup just to run it.`,
        },
      },
      apps: {
        number: "03",
        slug: "real-apps",
        name: "REAL APPS. LESS OPS.",
        menu: "3 REAL APPS",
        field: "BUILT IN THE CLOUD. POWERED BY SERVERLESS.",
        shortField: "REAL APPS. CLOUD FROM THE START.",
        projection: "REAL APP -> SERVERLESS",
        mobileProjection: "APP -> SERVERLESS",
        category: "devs",
        lines: [
          "REAL APPS, NOT JUST ONE-PROMPT MVPS.",
          "BUILT-IN SERVERLESS. NO EXPENSIVE SERVER TO RENT.",
        ],
        mobile: [
          "REAL APPS. CLOUD FROM THE START.",
          "SERVERLESS. NO SERVER TO RENT.",
        ],
        story: {
          id: "usp-apps",
          title: "BEYOND THE ONE-PROMPT MVP.",
          tag: "03 / BUILT-IN SERVERLESS",
          body: `Ardor can build real apps, not just Lovable-style one-prompt MVPs.

It does not run on your computer. Your app starts in the cloud, with built-in serverless infrastructure.

You do not need to rent expensive always-on servers. Usage-based infrastructure keeps costs lower by charging for the work your app actually does.`,
        },
      },
    },
    Al = [
      {
        id: "people",
        label: "EVERYONE",
        description: "EVERYDAY IDEAS, MADE REAL",
      },
      { id: "devs", label: "DEVS", description: "FROM COMMIT TO PRODUCTION" },
      {
        id: "teams",
        label: "TEAMS",
        description: "KNOWLEDGE THAT WORKS TOGETHER",
      },
    ],
    Kr = [
      {
        id: "spreadsheet",
        category: "people",
        title: "SPREADSHEET -> APP",
        tag: "FILES / EVERYDAY TOOLS",
        teaser: "Excel becomes a working app.",
        body: `Give Ardor an Excel file and explain how you want to use it. The agent understands your data and builds a practical app around it.

Your existing spreadsheet becomes the starting point for a tool you can work with daily.`,
        prompt: "Turn this spreadsheet into an app for managing our inventory.",
      },
      {
        id: "portfolio",
        category: "people",
        title: "A PORTFOLIO THAT WORKS",
        tag: "CREATE / PUBLISH / UPDATE",
        teaser: "Give your work a home online.",
        body: `Bring your work samples and professional background. Ask Ardor to create a portfolio you can put online and keep up to date.

Send the finished site to a future client or employer. Hosting for static sites is free across all plans.`,
        prompt: "Build a portfolio from these projects and my experience.",
      },
      {
        id: "personal-os",
        category: "people",
        title: "AN OS FOR YOUR LIFE",
        tag: "TASKS / CALENDAR / NOTES",
        teaser: "One system, across devices.",
        body: `Make a personal workspace for your schedule, to-dos, documents and regular routines. Ardor brings those pieces into a system built around your needs.

Use the chat to request changes and access your work from different devices.`,
        prompt: "Create a personal OS for my tasks, notes and weekly routines.",
      },
      {
        id: "research",
        category: "people",
        title: "REDDIT -> REAL INSIGHT",
        tag: "RESEARCH / SOURCE LINKS",
        teaser: "Find signals in the threads.",
        body: `Point Ardor at specific Reddit communities or discussions. It studies what people say, identifies repeated problems and summarizes the sentiment.

Findings include quotations and links, so you can trace insights back to their sources.`,
        prompt: "Analyze these Reddit threads for recurring customer problems.",
      },
      {
        id: "pipeline",
        category: "devs",
        title: "ONE PROMPT. FULL CI/CD.",
        tag: "BUILD / PREVIEW / DEPLOY",
        teaser: "Connect commit to production.",
        body: `Tell Ardor how you want to ship your code. It connects the build process, preview environments and production deployment into a CI/CD workflow.

Define the journey from a new commit to a live release in plain language.`,
        prompt: "Set up a CI/CD pipeline with previews and production deploys.",
      },
      {
        id: "self-host",
        category: "devs",
        title: "SELF-HOST YOUR NEXT TOOL",
        tag: "3,000+ SELF-HOSTED APPS",
        teaser: "Your tools, on your terms.",
        body: `Choose from more than 3,000 free self-hosted applications and ask Ardor to deploy one. Options include Nextcloud, Mattermost, Plane, Jitsi Meet and Vaultwarden.

Running infrastructure has usage-based costs, separate from the free app itself.`,
        prompt: "Deploy Nextcloud so our team can share files in one place.",
      },
      {
        id: "mcp",
        category: "devs",
        title: "CONNECT TOOLS OVER MCP",
        tag: "YOUR STACK / CONNECTED",
        teaser: "Let agents call your tools.",
        body: `Make your tools available to agents through MCP. Ardor supports connecting servers with OAuth, bearer-token authentication or custom headers.

Agents can find and use the connected tools without a separate custom wrapper.`,
        prompt: "Connect our MCP tools and help me work across our stack.",
      },
      {
        id: "knowledge",
        category: "teams",
        title: "YOUR COMPANY KNOWLEDGE",
        tag: "SHARED SKILLS / CONTEXT",
        teaser: "One source for people and AI.",
        body: `Turn established company practices into a library of reusable skills. Both people and agents can draw on a consistent, current set of instructions.

Project context travels with the work, including the reasoning behind it.`,
        prompt: "Turn our operating procedures into reusable team skills.",
      },
      {
        id: "proposals",
        category: "teams",
        title: "PROPOSALS, TOGETHER",
        tag: "SALES / REUSABLE SKILLS",
        teaser: "Consistent proposals, shared.",
        body: `Give your team a common starting point for sales proposals. Shared skills carry your company knowledge into each draft.

Colleagues can generate a proposal, then work together on revisions and the final result.`,
        prompt: "Create a sales proposal using our shared company skills.",
      },
      {
        id: "onboarding",
        category: "teams",
        title: "ONBOARD IN ONE PROMPT",
        tag: "WORKSPACE / PERMISSIONS",
        teaser: "Give new people a head start.",
        body: `Explain the new teammate's role and ask Ardor to prepare their workspace. It can assemble the relevant project context and access permissions.

Collaboration features require a paid plan. Access remains under your control.`,
        prompt: "Prepare the workspace and context for our new team member.",
      },
      {
        id: "seo",
        category: "teams",
        title: "SEO THAT KEEPS MOVING",
        tag: "MONITOR / REVIEW / UPDATE",
        teaser: "Keep every change reviewable.",
        body: `Use Ardor to follow your website's technical health and identify SEO problems. It prepares checked updates for page metadata, sitemaps and content priorities.

Review the proposed changes as you keep improving the site.`,
        prompt: "Check our technical SEO and prepare reviewable improvements.",
      },
    ],
    $r = {
      id: "overview",
      title: "ONE AGENT. EVERY APP. ANY TASK.",
      tag: "ARDOR / PRODUCT OVERVIEW",
      body: `Ardor is an AI agent that builds, deploys and runs apps. Describe the result in plain words.

01 / ALWAYS IN THE CLOUD
Close your laptop. Start tasks from your phone. Your agent has its own cloud computer.

02 / BUILD TOGETHER
Vibe-code with other people and share private company automations, without making everyone set up a local project.

03 / REAL APPS. LESS OPS.
Go beyond one-prompt MVPs. Built-in serverless infrastructure runs your apps in the cloud, without renting expensive always-on servers.`,
    },
    ardorFree = {
      id: "free",
      title: "TOP GPT MODELS. FREE PLAN.",
      tag: "04 / FREE ACCESS / $0 A MONTH",
      body: `The Free plan costs nothing and comes with a generous token allowance, enough to build something real. It renews in rolling 5-hour and weekly windows.

GPT-6 ASTRA + GPT-6 SOL
Our top GPT models are open on every plan, Free included, in a limited-time promo with 10\xD7 usage.

GPT-5.6 TERRA + GPT-6 LUNA
Part of the Free plan as standard.`,
    };
  var TM =
      "M12.6454 7.20703L16.0854 3.76666C16.1385 3.71328 16.1683 3.64107 16.1683 3.56579C16.1683 3.49052 16.1385 3.4183 16.0854 3.36492L14.6391 1.91846C14.5857 1.86541 14.5135 1.83564 14.4382 1.83564C14.3629 1.83564 14.2907 1.86541 14.2373 1.91846L10.7973 5.35882C10.6165 5.5396 10.3101 5.40898 10.3101 5.15784V0.286275C10.3101 0.130554 10.1846 0 10.0239 0H7.97993C7.82426 0 7.69365 0.125544 7.69365 0.286275V5.15795C7.69365 5.41411 7.38734 5.53965 7.20656 5.35882L3.76148 1.91345C3.7081 1.86036 3.63587 1.83056 3.56058 1.83056C3.48529 1.83056 3.41306 1.86036 3.35968 1.91345L1.91339 3.35991C1.86036 3.41331 1.8306 3.48552 1.8306 3.56078C1.8306 3.63604 1.86036 3.70825 1.91339 3.76165L5.35347 7.20202C5.53424 7.38284 5.40369 7.68922 5.15254 7.68922H0.286275C0.130554 7.68922 0 7.81476 0 7.97549V10.0196C0 10.1753 0.125544 10.3058 0.286217 10.3058H3.00315C3.74138 10.3058 4.41938 9.92413 4.81605 9.30136C5.15386 8.77285 5.58835 8.31281 6.09671 7.94537C6.22225 7.85496 6.3478 7.76955 6.48336 7.69423C6.86005 7.47326 7.26179 7.29744 7.69365 7.18197C8.07416 7.07961 8.46502 7.02063 8.85879 7.00616H9.14501C9.5388 7.01653 9.92994 7.07386 10.3101 7.17691C10.742 7.29243 11.1538 7.46825 11.5305 7.68922C11.6611 7.76454 11.7866 7.84995 11.9122 7.94031C12.4244 8.30697 12.8613 8.76901 13.2028 9.30136C13.5995 9.92413 14.2775 10.3058 15.0157 10.3058H17.7226C17.8783 10.3058 18.0089 10.1803 18.0089 10.0196V7.97543C18.0089 7.81971 17.8833 7.68916 17.7226 7.68916H12.8563C12.5901 7.69417 12.4645 7.3878 12.6454 7.20703ZM5.85058 10.3108H5.84557L6.31762 9.83872C6.46864 9.65248 6.63864 9.48247 6.82487 9.33142C6.9454 9.23099 7.07595 9.14057 7.20651 9.06024L7.20962 9.05834L7.20651 9.05523C7.36217 8.9598 7.52284 8.87947 7.69359 8.80915C8.09539 8.64341 8.53733 8.55299 8.99931 8.55299C9.46134 8.55299 9.90328 8.64341 10.305 8.80915C10.4758 8.87947 10.6365 8.9598 10.7922 9.05523C10.9278 9.13556 11.0533 9.22598 11.1789 9.32641L11.2063 9.35388C11.3728 9.49172 11.5259 9.64487 11.6637 9.81131L11.6861 9.83371L12.1582 10.3058L13.9761 12.1239L16.0903 14.2383C16.1959 14.3488 16.1959 14.5296 16.0853 14.6401L14.639 16.0865C14.5285 16.197 14.3478 16.197 14.2373 16.0865L13.037 14.8862L11.9522 13.8014L10.3101 12.1591V18H7.69365V12.1606L4.97171 14.8862L3.76643 16.0915C3.71305 16.1446 3.64084 16.1744 3.56556 16.1744C3.49029 16.1744 3.41807 16.1446 3.36469 16.0915L1.91829 14.6451C1.86524 14.5917 1.83546 14.5195 1.83546 14.4442C1.83546 14.3689 1.86524 14.2967 1.91829 14.2433L4.03756 12.1239L5.84551 10.3158L5.85058 10.3108Z",
    ta = class {
      constructor() {
        ((this.frames = []), (this.frame = 0));
        let t = 10,
          e = 14,
          n = 4,
          s = document.createElement("canvas");
        ((s.width = t * n), (s.height = e * n));
        let r = s.getContext("2d", { willReadFrequently: !0 }),
          a = new Path2D(TM);
        for (let o = 0; o < 80; o++) {
          let l = o / 80,
            c = Math.max(0, Math.min(1, (l - 0.44) / 0.4)),
            u = c * c * c * (c * (c * 6 - 15) + 10),
            h = u * Math.PI * 2,
            d = Math.cos(h),
            p = Math.sign(d) * Math.max(0.14, Math.abs(d));
          (r.clearRect(0, 0, s.width, s.height),
            r.save(),
            r.translate(s.width / 2, s.height / 2),
            r.scale((s.width / 18) * 0.94 * p, (s.height / 18) * 0.96),
            r.rotate(Math.sin(l * Math.PI * 2) * 0.035),
            r.translate(-9, -9),
            (r.fillStyle = "#fff"),
            r.fill(a, "evenodd"),
            r.restore());
          let g = r.getImageData(0, 0, s.width, s.height).data,
            E = new Uint8Array(t * e);
          for (let f = 0; f < e; f++)
            for (let S = 0; S < t; S++) {
              let x = 0;
              for (let V = 0; V < n; V++)
                for (let C = 0; C < n; C++)
                  x += g[((f * n + V) * s.width + S * n + C) * 4 + 3];
              E[f * t + S] = x / (n * n * 255) > 0.38 ? 1 : 0;
            }
          let m = [];
          for (let f = 0; f < e; f += 2)
            for (let S = 0; S < t; S++) {
              let x = E[f * t + S],
                V = E[(f + 1) * t + S];
              m.push(x ? (V ? "\u2588" : "\u2580") : V ? "\u2584" : " ");
            }
          this.frames.push(m);
        }
      }
      draw(t, e, n, s, r = !1) {
        ((s = Math.max(0, s)),
          (this.frame = r
            ? 0
            : Math.min(
                this.frames.length - 1,
                Math.floor(((s % 8) / 8) * this.frames.length),
              )));
        let a = this.frames[this.frame],
          o = r ? -20 : ((s % 3.4) / 3.4) * 13 - 3;
        a.forEach((l, c) => {
          let u = Math.floor(c / 10),
            h = c % 10,
            d = Math.abs(h * 0.36 + u - o) < 0.9;
          t.put(e + h, n + u, l, d ? 3 : 1);
        });
      }
    };
  var wu = " .,:;-=+*ox%#@MW";
  function IM(i, t, e, n) {
    let s = Math.hypot(t + 0.5 - n.x - 5, (e + 0.5 - n.y - 3.5) * 1.5),
      r = Math.max(0, Math.min(1, (s - 7.2) / 7.2)),
      a = 1 - n.clearance * (1 - r * r * (3 - 2 * r));
    return wu[Math.floor(Math.max(0, Math.min(1, i)) * a * (wu.length - 1))];
  }
  var ea = class {
    constructor() {
      ((this.duration = 5200),
        (this.started = null),
        (this.skipAt = null),
        (this.phase = 0),
        (this.presentation = { x: 0, y: 0, clearance: 0, opacity: 0 }));
    }
    reset() {
      ((this.started = null),
        (this.skipAt = null),
        (this.phase = 0),
        (this.presentation = { x: 0, y: 0, clearance: 0, opacity: 0 }));
    }
    skip(t) {
      this.skipAt === null && (this.skipAt = t);
    }
    elapsed(t) {
      return (
        this.started === null && (this.started = t),
        Math.max(0, t - this.started)
      );
    }
    remaining(t) {
      return this.skipAt === null
        ? this.duration - this.elapsed(t)
        : Math.max(0, 280 - (t - this.skipAt));
    }
    draw(t, e) {
      let n = this.elapsed(e),
        s = n * 0.001,
        r = Math.min(1, n / this.duration);
      this.phase = r < 0.28 ? 0 : r < 0.65 ? 1 : r < 0.84 ? 2 : 3;
      let a = t.cols,
        o = t.rows,
        l = (a - 1) / 2,
        c = o * 0.47,
        u = (P, L) => {
          let W = Math.max(0, Math.min(1, (r - P) / (L - P)));
          return W * W * (3 - 2 * W);
        };
      this.presentation = {
        x: Math.floor(l) - 5,
        y: Math.floor(c) - 3,
        clearance: u(0.66, 0.765),
        opacity: u(0.765, 0.9),
      };
      let h = new Float32Array(a * o).fill(-1 / 0),
        d = new Float32Array(a * o),
        p = (Math.sin(s * 0.92 - 1.2) + 1) * 0.5,
        g = s * 0.39,
        E = s * 0.31,
        m = Math.cos(g),
        f = Math.sin(g),
        S = Math.cos(E),
        x = Math.sin(E),
        V = r > 0.74 ? 1 - Math.min(1, (r - 0.74) / 0.22) : 1,
        C =
          Math.min(a * 0.28, o * 0.45) *
          (0.48 + Math.min(1, s * 0.9) * 0.52) *
          (0.35 + V * 0.65),
        I = (P, L, W, B) => {
          let $ = L * m - W * f,
            G = L * f + W * m,
            ot = P * S + G * x,
            ht = G * S - P * x,
            pt = 6.9 / (6.9 - ht),
            wt = Math.round(l + ot * C * 0.65 * pt),
            kt = Math.round(c - $ * C * 0.4 * pt);
          if (wt < 2 || wt >= a - 2 || kt < 7 || kt >= o - 8) return;
          let Y = kt * a + wt;
          ht > h[Y] &&
            ((h[Y] = ht), (d[Y] = Math.min(1, B * (0.56 + pt * 0.35))));
        };
      for (let P = 0; P < 210; P++) {
        let L = (P / 210) * Math.PI * 2,
          W = Math.cos(L),
          B = Math.sin(L),
          $ = 1.5 + 0.52 * Math.cos(L * 3 + s * 0.24),
          G = $ * Math.cos(L * 2),
          ot = $ * Math.sin(L * 2),
          ht = 0.78 * Math.sin(L * 3);
        for (let pt = 0; pt < 15; pt++) {
          let wt = (pt / 15) * Math.PI * 2 + s * 0.23,
            kt = 0.26 + 0.15 * p,
            Y = (1.65 + kt * Math.cos(wt)) * W,
            it = (1.65 + kt * Math.cos(wt)) * B;
          I(
            Y * (1 - p) + (G + kt * Math.cos(wt) * W) * p,
            it * (1 - p) + (ot + kt * Math.cos(wt) * B) * p,
            kt * Math.sin(wt) + ht * p,
            0.27 + (0.65 * (Math.cos(wt - 0.65) + 1)) / 2,
          );
        }
      }
      for (let P = 0; P < 3; P++)
        for (let L = 0; L < 160; L++) {
          let W = (L / 160) * Math.PI * 2 + s * (P % 2 ? -0.3 : 0.3),
            B = 2.35 + P * 0.13;
          I(
            Math.cos(W) * B,
            Math.sin(W) * B * Math.cos(P * 0.86 + s * 0.12),
            Math.sin(W) * B * Math.sin(P * 0.86 + s * 0.12),
            0.2 + P * 0.06,
          );
        }
      for (let P = 0; P < d.length; P++)
        if (d[P] > 0.015) {
          let L = d[P] * (r > 0.85 ? Math.max(0, (1 - r) / 0.15) : 1),
            W = P % a,
            B = Math.floor(P / a),
            $ = IM(L, W, B, this.presentation);
          $ !== " " && t.put(W, B, $, L > 0.72 ? 3 : L > 0.38 ? 1 : 2);
        }
      let b = [
          "EXCITING THE PHASE FIELD",
          "FOLDING THE CHARACTER LATTICE",
          "RESOLVING A COHERENT SIGNAL",
          "OPENING THE INTERFACE",
        ],
        U = "A R D O R / SIGNAL GENESIS";
      (t.text(Math.floor((a - U.length) / 2), 3, U, 1),
        t.text(3, 5, `PHASE 0${this.phase + 1} / ${a}x${o}`, 2),
        a > 50 && t.text(a - 24, 5, "MONOCHROME / LIVE FIELD", 2));
      let _ = b[this.phase];
      t.text(Math.floor((a - _.length) / 2), o - 7, _, 1);
      let y = Math.min(36, a - 10),
        w = Math.floor(y * r);
      t.text(
        Math.floor((a - y - 2) / 2),
        o - 5,
        "[" + "=".repeat(w) + ".".repeat(y - w) + "]",
        2,
      );
      let H = "[ ENTER / ESC ] SKIP SEQUENCE";
      return (
        t.text(Math.floor((a - H.length) / 2), o - 3, H, 2),
        this.skipAt === null ? 1 : Math.max(0, 1 - (e - this.skipAt) / 280)
      );
    }
  };
  var na = {
    source: "rickroll-roll.gif",
    sourceSha256:
      "08e2318b5fefed88c660f42ec527c20c27a4a3b9aa4982c4aa0cef1bacd25e1f",
    frameCount: 40,
    durations: [
      50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50,
      50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50, 50,
      50, 50, 50, 50,
    ],
    variants: {
      desktop: {
        width: 52,
        height: 25,
        packed:
          "QyESMyEQAANEVDNFMhAAE0M0VVUyMhATISMjMyMyEBEjMjQ0RFVDEBE0REVFVVQxEAIzEAEzMyASMzMRMzRCEkUyEjMjRUVUVVQyADM0ABIzEjMhIxEzMiR4mZdjIQEkVVQlVEQgE0QAAjMzMxATMjNBWrzMy7YhESNFVEQzRVMjQwACMiIDMSITMzOLzMuqqkMiI0VVRVNEQ1VTASMyEzIREAEzRpmId2aJZTIkVVUzVVU0RFMTMzMiMwAQATMmmImHd3lVVFU1VSJDNFQjQzMzMjMzIBEBM0V5mJd3Z0NDNVVVM0EkVEREIRERIxMyEiIzI2iImGZmVFMjVVU0QTM0MzMhERJDJEQyIzQyWIiHZmVTJVM1VVVTQiVCERIiI0QzVTEDM0VVd4h2dVQTZVVVQ0VERVMhM0REQiNUUxNERFNYmXZmqnVWVVVDVVM1ZURDM0MhIzNEE0Q0VUiZd3fe/suYdkRVRDI0VTIiRTEjIjQzVERnaJiJd93u7//shVQ0QhNDIiNVQjMkM0RVabyFeJhK7d7u7e7XVURBNEJDRUNFQ0M0RWnO76dXdo/d3u7d3ehVVVNEQ0VUIjREMRNYzu3u3amq3t3e7u7u6UNFVTEkNUMzNEMQAUru7u7vyprd3e7u7u3qUzRUIiM1QyIjRDEUae7u7u7KrO3d7u7u7fpTNEQREUVDMyNDQ0RY3u7u7sqs7d3u7u7u7XRUVBAARUMzM0IjMkne7u7vy73t3u/u7u7fllNEIRFVVEQzQiMySd7u7u/Lzd3e7u7u7d62RFUyEkVDNCNDM0RIze7u78vN7d7u7u7t3tdlVTMzRUMzI0MxJFaJ7+7vzM3u3u7u7u7e50ZVMzNDIRIzIRAAA0RUM0RCEAATQzRVVTIyEBMhIyMzIzIQESMyNDREVEMhETRERUVVVDEQAjMQATMzIBIzMxEzNEIlZ2VDMyNFRVRVVEIAMzQAEjMSMyEjETMyJIvM3blBASRVVCVURCATRAACMzMzEBMyM0I3vMzMupMRI0VVRDNFUyNDAAIyIgMxIhMzMlmqmId4lSIjRVVFU0RDVVMBIzITMxEQATM1aYiHdmiGMiRVVTNVVTREUxMzMyIzABABMyVomZl3d3VUVTVVIkM0VCNDMzMyMzMgEQEzREeYiHZmY0M1VVUzQSRUREQhEREjEzISIjMiNoiIhmZUUyNVVTRBMzQzMyEREkMkRDIjNDJFaIiHZlMlUzVVVVNCJUIREiIjRDNFMQMzRVU3iId2Z1RmVVVDRURFUyEzRERCI0RTE0REUzeoh3ae7Kl3ZkNVVDVlREMzQyEjM0QTRDRmaKmIhq7u/+7KhVVEMjRVMiJFMSMiNDNUVXmmmImFzt7u7u7qZDRCE0MiI1VCMyQyRFV63uhniGvt3u7t3etlREI0QkNFQ0VDQzRFe97u+2iZvt3e7u3t7GVVU0RDRVQiNEQxE1e+7e7vuZrO3d7u7u7eY0VVMSQ1QzM0QxABN87u7u7Kq93d7u7u7e50NFQiIzVDIiNEMRRWvu7u7sqs7d3u7u7u7qQ0RBERNUIzI0NDREau7u7vy7zt3e7u7u7u51RUEABFQzMjQiMyNp7u7u/Lze3e7+7u7t35U0QhEVVURDNCIzI2jf7u78u97d7v7u7t3etjVTIiRUMzI0MzRDVr7u7vzM3t3u7u/u7t7HVVMzNFQyMjQzEkVXz+7u/M3u3e7u7/7u7rVlUzM0MhEzMhEAADRFQzREIREBNDNFVVMjIQEyEjIzMjMhARIzI0NERUVURDNERFRVVUMRACMxABM0MgEjMzETM0Qieau6l0I0VFVFVUQgAzNAASMxIzMSMRMzIji8zMy6YhNFVUJVREIBNEAAIzQzMQEzIzQiWruqmJmDEjRVVEM0VTI0MAAjMyAzEiEzMxJqmHdmaIQiNFVUVTRENVUwETMhMzERAAM0U2mJmHeIcyNFVVM1VVNURTEzMzIjMAEAEzJVaIiId2ZlRVNVUiQzRUI0MzMzIzMyARATNENImIl2ZkU0VVVTNBJFRERCERESMTMhIiMyEkZ4iHZlVUM1VVNEEzNDMzMRESQyREMiMzMkU1iIdmZUVTNVVVVEIlQhESIiNEM1UxAzNFVTeYmHZ7yId2ZUNFREVTIjNEREIjVFMTRERTN6iId43v7tuoZFVUNWVEQzNDISMzRBNENGeYmYiWjd7u7/7ZZUQyNVUyIkUxIyI0M1VXrNmYiXfe3u7u3e50NEITQyIjVUIzJDJEaK3u7HeIjO3d7u3d3nVEQjRCQ0VDRUNDNFWd7t7veJm+3d7u7u7fhVVTRENFVCI0RDETVq7u7u+6qs7d3u7u7t+DRVUxJDVDMzRDEAE2ru7u7sur3d3u7u7u37U0VCIjNUMiI0QxFFWe7u7vzLzd3e7u7u7t+DREERE1QjMjQ0NERY3u7u/MvN3d7u7u7t3sZVQgAEVDMyNCIzI1fe7u78y97d7v7u7u3e6ERSERRVREM0IjMjVs7u7vzL3t3u7u7u7t7pRVMiJFQzMjQzNENVnv7u/N3e3e7u7/7u7uhVUzM0VDIyNDMSRVbP7u783e7t3d7//u7uxWVTMzQyETMyEQAANEVDNFQiIiI0M0VVUyMhATISMjMyMyEBEjMjQ0RERomamGREVFVVQxEAIzEAEzQyASMzMRMzRCN6zMzLlDRUVURVQyADM0ABIzEjMhIxEzMiNqu7u6qnI0VVQlVEQgE0UAAjMzMxATMjNCE4uYh3Z4ciJFVEQzRVMjQwACMzIDMSITMzETiomYZ3hzI0VVRVNEQ1VTARMyEzIREAAzNTN5iIh3d0I0VVUzVVU1RFMTQzMiMwAQATMlRGmIiXZmVVU1VSJDNFQjQzMzMjMzIBEBM0QyV4iIdmRTRVVVM0EkVEREIRERIxMyEiIzIiRWeIh2ZlQzVVU0MjM0MzMhERJDJEQyIzMyRTN5mYdol3Q1VVVTQyVCERIiI0QzRTEDM1VVNpiId2vu26h2QkVEVVMiM0REQiNEUxNERFRnqIiIbN3v/+2nVVQ1ZURDM0MhIzNEE0VFi9qpiZWN3e7u7u51RDM1VTIiRTEjIjQzV4ve7Jh4eN7d7u7d3oU0QhNDIiNVQjMkM1SM7u7vmJmt7d3u7u7fhURCNEJDRUNFQ0M0Vq7u7u+Iqb3d3e7u7u6lVVNEQ0VUIjREMRNWru7u78qqzt3e7u7u76RFVTEkNUMzNEMQATae7u7uy6vd3d7u7u7u+DRUMiM1QyIjRDEUVZ7u7u7MvN3e7u7u7u39VFQRETVCMyNDQ0RFje7u7szN7d3u/u7u3e6lVCAARUMzI0IjMjV97u7uy73uy87u7+7t3sZVIRFVVEQzQiMyNWvu7u/Mze7Jq8/v7u7uxlUyIkVDMyMzM0Q1au/u783e7sqZz+7u7u6VVTMzRUMjI0MxJFVr7v7vzN7u25nO7u7u+1ZVMzNDIRMzIRAAE0RUM0VEVmVEQzRVVTIyEBMhIyMzIzIQESMyNDRERGvN3Mp0VUVVVDEQAjMQATMzIBIzMxEzNEI3rM3cy6RFRVRVVEIAMzQAEjMSMyEjETMyIkm6mYiJpSRVVCVURCATRQACMzMzEBMyM0IRS6iHZmemI0VVRDNFUyNDAAIzMgMxIhMzMRFKmZmWiIQjRVVFU0RDVVMBEzITMxEQADM1MmiIiJdmYzRVVTNVVTVEUxMzMyIzABABMyVEV5iJhmZVVTVVMkM0VCNDMzMyMzMgEQEzRDJEaIh2ZVRFVVUzQSRUREQhEREjEzISIjMiJFVpiIdmdTNVVTRCMzQzMzEREkMkRDIjMzJFMmiZh2jbhlZlVFRDJUIREiIjRDNFMQNDVVVGmImHeu7/7JdURVVVUyIzRERCI1RTE0RFaLmZiJhb7e7v/9tlVDVlREMzRCEjM0QjVnnO65mIda3d7u7t75VEMzVVMiJFMSMiNDR63u7tqYia7d3u7t3etTRCE0MiI1VCMyQyVa7u7u+4mazt3e7u7u62REI0QkNFQ0VDQzRWru7u76eqvd3e7u7u7tZVU0RDRVQiNEQxE1au7u7uyqrN3u7u7u7e1kVVMSQ1QzM0QxABNp7u7u7bq93Kzf7u7t77RFQyIzVDIiNEMRRWnu7u7tu83ria3+7u7e+UVCERNUIzI0NDREae7u7u28zeuYm+7u7t3tdVIABFQzMjQiMyNX3u7u7bze7Kmb7u7u7u6WUhEVVURDNCIzI1fO7u7tzd7tupvu7u7u7oVTIiRUMzI0MzRDVr/+7u3N7u7czezu7u7sVVMzNFQyMjQzEkZnre/u/c3u7tzN7d7u78ZlVDM0MhAjMhEAATRFQzRDWJmphjNFVVMjIQEyEjIzMjMhARIzI0NEREatzMzLdVRVVUMRACMxABMzMgEjMzETM0Qjeru7y7uVVFVFVUQgAzNAASMxIzISMRM0IhJ7mId2eaRFVVJVREIBNFAAIzMzMQEzIzQhEouYiGZokzVVVEM0VTI0MAAjIyAzEiEzMxESaoiJh3dCNFVUVTRENVUwEjMhMyERAAMzUyN4iImGZzNVVVM1VVNERTE0MzIjMAEAEzJURFeImXZlVVNVUyQzRUI0QzMzIzMyARATNEMkRYiIZlVEVVVTNBJFRERCERESMTMhIiMyIkVWiZl3aGQ1VVNEIzNDMzMRESQyREMiM0M0UzaImGaO63ZmVUU0MlQhESIiNEM1UxA0RVZoiYiIhq7f/+yGRFVVVTIjNEREIjVFMTVWi96pmIl1zt7u7v7XVUNWVEQzNEISQzRCR5zu7sqYdmvt3u7u3epkQzNVUyIkUxIyJENb7u7u25iZvd3d7u3d61NEITQyIjVUIzJENWvu7u7siZrNzMze7u7rZEQjRCQ0VDRURDNVe+7u7vt5msyJrO7u7u5lVTRENFVCI0RDETV77u7u7Zqs25iK7u7u72RVVBJDVDMzRDEAE3vu7u7tqr3bmYru7u7u1kVDIjNUMiI0QxFFa+7u7u2qvd26m+7u7u38ZUIRE1QjMjQ0NERq7u7u7bvO3dyr3d7u7u6WUhAEVDMyNCIzI2ru7u7tvN7u3d7s3e7u7thTERVVREM0IjMjaM3u7u283u7u7u3u7u7vplMiJFQzMjQzNENorO7u7bzu/////u7u7v1lUzM0VDIxNDMSRoma3u7tze7///7v/+7vx1VUMzQyEDMyEQAANEVDNENZu7u5Q0VVUyMhATISMjMyMyEBEjMjQ0RFVqzM3MulVFVVQxEAIzEAEzMyASMzMRMzRCJqqqqqq7ZUVUVVRCADM0ABIzEjMhIxEzQiEmuYh2ZopUVVUlVEQgE0UAAjMzMxATMjNCERa5mad2ekNVVUQzRVMjQwACMzIDMSITMzERJ4iImGZlM0VVRVNEQ1VTARMyEzMREAAzNTI2mIiYdXQ1VVUzVVU1RFMTQzIiMwAQATMlRERoiIdmVVU1VTJDNFQjRDMzMjMzIBEBM0QyREiIh2VkRVVVM0EkVEREIRERIxMyEiI0IiRVaJmYdpZDVVU0QjM0MzMxERJDJEQyI0QzRlVoiYdo7rhnZVRTQyVCERIiI0QzVTEDRGeK2ZiIiGvt//7IVEVVVVMiM0REQiNUUxRore7qmYiFfO7u7v/sZVQ1ZURDM0QhJDNEJs7u7uuph3jd3N7u7d6VRTM1VSIiVTEjIkQ33u7u7amZrNyqvO7d3qU0QhNDIiNVQjMkQ1ju7u7vuJmt2oib7u7upURCNEJDRUNFVEM1ae7u7u+nq83KmIvu7u7WVVNEQ0VUIjREMRNp7u7u78m7zu25i+7u7uZFVUEkNVMzNEMQEUru7u7u2pre7tut7u7e7GRUMiM1QyIjRDEUaN7u7u7LvO7u/u7t3u7vxlQhETVCMyNDQ0RY3v/u7svN7u7//9vt7u7rdSEARUMzI0IjM1ruy97uy73u7////+7u7u+mMRFVVEQzQiMyaamr3u/arf7v////7u7u/HUyIkVDMyNDM0RYmYvO78zu7v//////7u7oVTMzRUMjE0MxJGmpiu7vzN7u///e/////pVVMzMzIQMzIRAAA0RUM0U0iru7hDRVVTMyEBMhIyMzIzIQESMyNDREVWnMzMzKVUVVVDEQAjMQATMzIBIzMxEzNEIlmqurqrxlRVVVVEIAMzQAEjMSMyEjETNCIRW6iHdmimRVVSVURCATRQACMzMzEBMyM0IRFamZp3Z7UlVVRTNFUyNDAAIyMgMxIhMzMREmiIeYZnYzRVVFU0RDVVMBEzITMxEQADM1MjaYiJl1ZDVVVTNVVTVEUxNDMyIzABABMyRERWeIl2ZVVTVVMkM0VCNEMzMyMzMwEQE0RDJEWIiGZmRFVVUzQSRUREQhEREjEzIiIkQiJFVomZh2ZDNVVTRCMzUzMzEREkMkRDIkRDNXZWiJdmi5dUVVVVNDJUIREiIjRDNVMRNWec3JmIh4a+7tp3ZDRVVVUyIzRFRCI1RTJ73v7tqoeIV97u7u7IVVVDVlREMzRCEkQ1RM7t7u6ql3Vt7cqr3u/GVFMzVVIiJVMSQiRG3u7u7sqIiL7sqHiu3ehDRCE0QiI1VDRCREnu7u7u6YiJ3u7aeL7d+FREI0QkNFQ0VUVEa+7u7u7nmZru7uuYvu74VVU0RDRVQiNVUyJs7u7u7vqZm/7u/sq+7vlEVVQSQ1UzM0UxElv+7u7u+5m97u7v/u3d+1NVQyIzVDIiNEQlnP7u//7ru77u7v///t3fpVVCERNUIzJENFnO7//Zmrq7v+7u///+7u78hlIQBFQzMkQjeszMupmZy5rf7u/////u7u/pYxEVVURDRCNp3dzduqvru97u7/////7u7vljIiRUMzI0NFne3e7d7/u73+7//////+7vplQzNFQyMjRDJYvLzu/++6vu7v/+/////vx1UzMzMhAjMhEAADRFQzRTR4mphkNFVVMjIQEyEjIzMjMhARIzI0NERUac3MzMdVRVVUMRACMxABMzMgEjMzETM0QiWKvMzLu1VFVFVUQgAzNAASMxIzISMRM0MhFbmYd2ebRFVVJVREIBNFAAIzMzMQEzIzQhEWuYiGdntDVVVFM0VTI0MAAjMyAzEiEzMxESWYiJd3hTNFVUVTRENVUwETMhMzERAAMzUyN4iImGZ0NVVVM1VVNURTE0MzIjMAEAEzJURFaImHZlVVNVUyQzRUI0QzMzIzNDARAUREMkRYiHZlVEVVVTNBJFRERCERESMTMiIiRCIkVWmZl3VUM1VVNEIzNDMzMRESQyRFMiREM2dVeYh2aHdkNVVUVEMlQhESIiNEM1UyFGZ5zbmYmHd77ah2ZUNFVVVTIjNEVUMjVVNJve/uyZh5ho3e7tynVFVUNWVEQzNEISRDVI/u7u7KqXZGzt3bve7HVUUzNVUiIlUxJCNGvt3u7uyoiYvt7biIzutkNEITRCIzVUNENUfe7u7u7oiIne7uyXi+7GVEQjVCQ0VTRVRTW+7u7u7ueIi+7u7riN7tZVVTRENFVCI1VTJc/u7u7u+pms7u7v2p3uxkRVVBJDVTMzRTInz+7u7u/7qa3u7u/+3e7nQ1VDIjNUMzJERGrf7u7/7tupvu7u///u7etTVUIRE1QjMkRIzu7u7uqZmqvP7u7////u76dVUhAEVDMyRDrNvdzNuZibu8/u7/////7u/pZTERVVRENEJ87u3e7Lu9u73+7v7////u7u6GMiJFQzMjRHzv7t7e//+6vv7u//////7u+mVDM0VDMyNENIq8vP//77ze7u///////u/XVTMzMyECMxEQAANEVDNFRGd3ZVM0VVUyMhATISMjMyMyEBEjMjQ0RFRpzd3clVVFVVQxEAIzEAEzMyASMzMhMzRCJovN3czIRUVUVVRCADM0ABIzEjMgIxEzQiEnuZiHeKlEVVUlVEQgE0UAAjMzMxATMjNCETipiHZmmTNVVUUzRVMjQwACMzIDMSITMzERN5iZl4eVI0VVRVNEQ1VTARMyEzMREAAzNTJYeIiWZnM1VVUzVVU1RFMTMzIiMwAQATMlREZ4iIZmVVU1VTJDNFQjRDMzMjM0MBEBREQyRGiIdmVURVVVM0IkVEREIRERIyMyIiJEMiRVeZmHZVQzVVU0QjM1MzMxERJDJEUyJEQzVlWIiHZlRVQ1VVRTQyVCERIiI0QzVTIUZnm7mJiId3vId2VVQ0VVVVMiM0RVQyNVU2q97++omHiWje/9uHZDVVQ1ZURDM0QhJENWz+7u76mpdlbO3u3e3IVVRDM1VSIiVTEkI1jt3d7u/KiIa/3u7LvN6FQ0QhNDIjNVQ0Q1av7u7u7tiHed7u7smJvZVURCNEJTRVNFVFSe7u7u7u14ia7u7u2ni9lVVVNEQ0VUIzVVNL/u7u7u7qmYzu7u/ric2ERFVTEkNVMzNFMmz+7u7u/+uZvu7u7/yZ3ZUzRUMiM1QzMkVXre7u7v/d2qq+7u7v/tzetjNFQhETVDMyRW3u/v7v65qqqr/u7u//7d7oVVVCAARUMzNFnt3O7O65mJqq3+7u/////u2mNVIRFVVEQ0Vu7u7e7su726zu7u/////+7+x1UyIkVDNDRGz/7u3t///8ze7u///////u7XVUMzRUMzI0RYrMy+///vy77u7//////+7pZVMzMzIQMzIRAAA0RUM0VEREM0QzRVVTIyEBMhIyMzIzIQESMyNDRERZvMy5ZEVUVVVDEQAjMQATNDIBIzMyEzNEJIvMzMykNVRVRVVEIAMzQAEjMSMyEjETNCI3qqqqqrYjRVVSVURCATRQACMzMzEBMyM0IUmYh2ZXliI1VVRTNFQyNDAAIzMgMxIhMzMROJmZeHeVMjRVVFU0RDVVMBEzITMxEgADM1NGeIh2ZnMjVVVTNVVTVEUxNDMyIzABABMyVVd4iHZmZVVTVVMkM0VCNEMzMyMzQwEQFERDJXmIdmU1RFVVUzQSRUREQhEREjIzIiIkQyJFeYh2ZVVDNVVTRCMzUzMjEREkMkRTIkRDNWSJmYdlQ1VDVVVVNCJUIREiIjRDNVMhNVeJhoiId2iFRlVVVDRUVVUyIzRFVDM1RVV6zf7Gipd4bO/bh2ZUNVVDVlREMzRCEkQ2vu7u7seZmHV93u/+yXRFVEMzVVMiJVMiQkju7u7u65qHVt7d7e7v11VDRCE0MiM1VDRDe+7u7u7up4iL7d7u3d3qVVREE0QlNFU0VUWN7u7u7u6md53t3u7t7upVVVUkRDRVQjNVVJ/u7u7u76mZru7u7u7M2lREVVMSQ1UzM0Uzr+7u7u7vyZm+3e7u7amnVDNEQiIzVDMyRVa/7u7v///ait7e7u/8h4dUMkRBEBNVMzNFWt/u//7Mzdqr7t7u7+uYmVVEVUIABFU0Q0ae7u/tqZq+66vu7u7v66nLZWU1UhEFVURDR9293bqpm977rO7u7+/tze/HVDVTIiRURENFru7t7bu+/vu9/u7////+7v12RVMzNFQzMkV93e7d3v//+73+//////7+7GRlUzMzMhAjMhEAADRFQzRUMzISNDNFVVMiIQEyEjIzMjMhARIzI0NERGiqqWVFRVRVVUMRACMxABMzMgEjMzITM0QmvMzMymM1VFVFVUQgAzNAASMxIzICMRM0Ilm8zLu7gxNFVVJVREIBNFAAIzMzMQEzIzQiaZh3dnmDIiVVVEM0VDI0MAAjMyAzEiEzMxJpiId2aHMiNFVUVTRENVUwETMhMzESAAMzU1iYmHdnYyNVVVM1VVNURTE0MzIjMAEAEzJVZ4iIdmZVVVNVUyQzRUI0QzMzIzNDARAUREM2iIhmZTVEVVVTNBJFRERCERESMjMiIiRDIkaIh2ZkVUM1VVNEIzNTMyMRESQyRFQiREM0VZiId1VDVUNVVVU0IlQhESIiNENFUyE1VndmiIh2Z1RGVVVUJFRFVTITNEVUMzVFRFeb3aWZh3h97ad2VVQ1VUNWVEQzNEISRDaLzu/uxamYhY7e/+yXZEVUQyNVUyIlUyJCSe7u7u7JiYZGzt3d7v6lVUNEITQyIzVUNEN87t7u7v2niHvt3d3d3tdFVEQTRCU0VTRVRY7u7u7u7qaHnt3d3e3e6FVVVSRENFVCM1VUn+7u7u7vqYi+3d7u7u7pVDRVUxJDVTMzRTOv7u7u7u+5ms7e7u7u3elUM0RCIjNUMzJFVZ/u7u7u78qa3t7u7bqruFQyREEQE1UzM0RHv+7v/+7u2pvt3u7tqHmoVURFQQAEVTRDRTjf7/7Mze7rrO7e7uuYm9lFZDRCEAVVRENFfc7uqJvN7vu97u7u/brN7HRUNVMiJFREQ0WNzMmqm97++77u7v//3e7v6FVFUzM0VDMyRX3dzLqt/+77zv7////+7u74RGVTMzMyEDMyEQAANFVDNFQhEQE0M0VVUyIhATISMjMyMyEBEjMjQ0VEVUMhE0RFVFVVQhEAIzEAEzMyASMzMhMzREeauoU0QjRUVUVVQyADM0ABIzEjMgIxEzQknNzMy5QRE0VVUlVEQgE0UAAjMzMxATMjNDerzLqqtiEiJVVUUzREMjQwACMzIDMSITMzOIiHdmiXMiI0VVRVNEQ1VTARMyEzMRIAAzRXmZh3d5dTI1VVUzVVU1RFMTQzMiMwAQATMlaJmXdmhVVFU1VTJDNFQjQzMzMjM0MBEBRERXiIdmZkNTRVVVM0EkVEREIRERIyMyIiJEMkaIh2ZkRFMzVVU0MTNEMzIxERJDJEUyJEQzRoiHZ1VUNVM1VVRTQiVCEBIiI0QzVTITRFVmiIh2VUITZVVVQkVEVVMhM0RVQzNUUyNVVnaJmHZpp1VWVVVDVVQ1ZURDM0QhJENVNXm9yHqoeFzv7blmZURVRDI0VTIiVTIkI1eL3v7pWJiGXN3u7/yVRVQ0MRNDIjNVQ0Q2rf7u7ut1d2Wu3d3d3ulUVURBNEJTVVNFVFfe7t7u79lpm/3d3d3d62VVVVJEQ0ZUMzVVSO7u7u7v2Zit7d3e7e7sZERFRTEkNVQzNFM5/u7u7u7qma3d3u7t7u1kMzREIiM1QzMkVUn+7u7u7vqZvdy6rN7u7WRCJEMQATVTMzREav7u7u7u/KrN3KiJzd3tZFRERBAARVNENFNK/u7u7u7tq87cqZre7uxkVkNEIQBVVEQ0U1ru/+7u7v663/7brO7u7XRFQ1UyEkVDRDREje7e7/7u/rzf7//d3e7vtVVUVDMzRUMzJEWJm93v/u7/vN7//+7d7u75U0ZlMzNDIQIzIRAAA0VUM0VCEAATQzRVVTIiEBMhIyMzIzIQESMyNDRURFMQETREVUVVVCEQAjMQATNDIBIzMyEzNERXh1MiMyNFRVRVVDIAMzQAEjMSMyAjETNCarzMyoQhETRVVSVURCATRQACMzMzEBMyMzWczdzLxyISIlVURTNEQyNDAAIzMgMxIhMzNYiYd3m4QyIjRVVFU0RDVVMBEzITMxEgADNYiId2Z6llMjVVVTNVVTREUxNDMyIzABABMyaJmXiHlkVUVTVVIkM0VCNDMzMyMzQwEQFERWiIdmZ1M1NFVVUzQSRUREQhEREjIzIiIkQkaJl2ZmNUVCNVVTQxMzUzMjEREkMkRTIkRDNYmHZmNVQ1UzVVVFNCJUIQEiIjRDNVMhNEVWeHmHZVQhRlVVVCRURFUyEzRFVDM1RTI1VFZ5iYZlllREVVVUNVVDVlQ0MzRCEkQ1UkZ4qnmal3fu7Kl1VVRFVEMjRVMiNVMjQjRVet79Z5mIZ+3u/+2nVFVDQxE0MiM1VDRDZ53v7u6VZ3Za7d3d3u1lRVREE0QlNVU0VUV9/u3u7sqWib/d3d3d3oVVVVUkRDRlQzNVVJ/u7e7u/JmJzt3d3d7ulVQ0VEMSQ1UzM0Uzr+7u7u79mZrd3u7d7u6lQzNEQiIzVDMyRVWv7u7u7u6pq8uZve3u7sVEIkQxABNVMzNERr/u7u7u77mbuoid7u7uxUVEREEABFU0Q0U1v+7u7u7v2rzbmK3u7u61RWQ0QhAFVURDRSW/7u7+7u/qvf/Kvu7+79ZEVDVTIRRUNENER8/v/v/u7+us//7u7u7v+lVVRUMzNFQzMkRXvv/+/+7v673u/+3e7u7/hDRmUzM0MhAzMhEAADRVQzRUIQABNDNFVVMiEQEyEjIzMjMhARIzI0NERFQxARNERVRVVUIRACMxABM0MgEjMzETM0Q0VlMRIzI0VFVFVUMgAzNAASMxIzICMRM0OKvMunUyERNFVVJVREIBNFAAIzMzMQEzIzRrzM3LyjEhIiRVVFM0RDI0MAAjMyAzEiEzNHmqmIm8UzIiNFVUVTRENVUwETMhMzESAAM1h4d2V6tlUyNVVVM1VVNURTE0MzIjMAEAEzN4mXd3mkVVRVNVUiQzRUI0MzMzIzNDARAURFiZdnZ4QjQ0VVVTNBJFRERCERESMjMiIiRDV5iHZmY1RTI1VVNDEzNTMyMRESQyRFMiREM2mIdmU1UyVTNVVUU0IlQhASIiNEM1UxE0RVaIeYdmVCE2VVVUJFRFVTITNEVUMjVFMjVUVomJh1dkQzRVVVQ1VTNWVDRDNEISRDVSRWeXiZqXa925h2RVVEVUQyNFUyI1UyNCNFR5zuppmYhb7u/+2oVUVUNDETQyIzVUNENWi9/u7GV3dlvt3d3u+VVFVEQTRCU1VTRVRY3/7u7tl3Vnvt3d3d3tZVZVVSRENGVDM1VUr+7t7u/7iZrt3d3d3u5lVDRUQxJDVTMzRTS/7u3u7vyZm97u7d3u7nREM0RCIjNUMzJFVs/u7u7u/Ymauaze3e7uhUQiRDEAFFUzM0RHz+7u7u7vury4ic7u7u6VRUREQQAEVTRDRSXP7u7u7u/Ku7mIzu7u74RFZDRCEAVVRENFJt/u7u7u78qt/rnO7/7uxURUNEMhFFREQ0RHvv/+/u7v683/7d7u7u/5RVVFQzM0VDMyRVeb3/7/7u/rvO//7e7u7v+FNGVTMzMyEDMyEQAANFVDNFQhAAE0I0VVUyIRATISMjMyMyEBEjMjQ0RFVDEBE0RFVFVVQhEAIzEAEzQyASMzMhMzRCE0QhEjMjRUVUVVQyADM0ABIzEjMhIxEzRGiZhlRDIQE0VVQlVEQgE0UAAjMzMxATMjRazMzMyUESEiJVVUQzREMjQwACMzIDMSITNGrM3My9kzMiI0VVRVNEQ1VTARMyEzMRIAA0Z4iIeLyDVTI1VVUzVVU0RFMTMzMiMwAQATNXmHdmm4NFVFU1VSJDNFQjQzMzMjM0MBEBRFmZeIeLUiNDRVVVM0EkVEREIRERIyMyIiJEWIh3ZnhDVFMjVVU0MTM0MzIxERJDJEUyI0RHiHZmZTVTJVM1VVRTQiVCEBIiI0QzVTETRFeZeJhlZUITVVVVQjVERVMRM0RVQyNUUyNVRpmJmFZTIhJFVVVDVVMlZUNEM0QhJENVJGeGmYmoaZhlRVVFVURVRDI0VDIjVTI0I0VYveeJiZhr7uy6hlVVRVQ0MRNDIjNVQ0Q3it/++liId1vt7v/9lVVVVURBNEJTRVNVVZzv7u77hWZVjd3d3d74VVVlVVJEQ0ZUMzVWz+7t7u/rmJnO3d3d3fpVVUNFRDAkNVMzNFbe7u3e7uyYmt7d3d3e/FVUMzRDIiM1QzM0WN7u7u7u7bma3d3u7e7tZVVCJEMQAUVTMzRY7u7/7u7tp6vd3L3u7u1kVVRERBAARVNENFfu/+zu7u7LrN7cmZz+7nREVkNEIQBVVEU0WO66m+7u7tur7uyXm+7vhERFQ0QiEUVERDRqy5mK7+7v66zv/8mc/u7oVFVUVDMzRUMzJGrcqYrv7u79rO//7K3u7v+VQ0ZVMzNDIQMzIRAAA0VUM0VCEAATQzRVVTIhEBMhIyMzIzIQESMyNDREVUMQATREVUVVVCEQAjMQATNDIBIzMyEzNEITRCESMyNFRVRVVDIAMzQAEjMSMyEjETNDRWVUQzMhATRVVSVURCATRQACMzMzEBMyNFir3cuWMRESIlVURDNEQyNDAAIzMgMxIhM0aszd28xzMyIjRVVFU0RDVVMBEzITMxEgADNXmYiJzYRVIjVVVSNVVTREUxNDMyIzABABM1iHdle8c0VUVTVVIkM0VCNDMzMyMzQwEQFEapiId6xSI0NFVVUyQSRUREQhEREjIzIiIkRZh3dnmTNUUyNVVTQxMzQzMjEREkMkRTIjRFmIdmZ2RVMlUzVVVFNCJUIQEiIjRDNVMRNEaZh4l2VlQgNVVVVCNURFUxEzRFVDM1RTI1VHmHmnNUMiEkVVVUNUQyVUM1QzRCEkQ1UkZ2iaiqdnZkMkVUVVRFVEIjRUMiNVMjQjRnm8mKmJl4y6h2ZVRVVFVDQxE0MiM1VTREic7/+1iYd2nu7u2odVVVVVREE0QlNFU1VX3v/u7rhWh1au3e7u7IRVVWVVQkRDRlQzNXz+7u7u7rmHme7d3d3utVVVQ0VEMSQ1U0M1je7u7u7uyYer7t3d3d7WVVRDNEMiIzVTMzWO7u7u7u7ZeKzu3e7t7tdFVUIjQxAARVMzNY7u7u//7tqZrO7t3u7u10VVVEREEABFU0Q1jv7v6prM25ms7u7czv/XRURVQ0QgAFVUREae7u2qmc3cmr3u7t2qrMdEREVCRCIRRURENq7u7bqa3e7Lre7e7aiau2REVVRUMzNFQzM2ru7dyq3/7tus7u7+uavMt0RDRlUzMzMhAzMhEAADRFQzRUIQABNCNFVVMiEQEyEjIzMjMhARIzI0NERVQxABNERVRVVUIRACMxABMzMgEjMzITM0QyNEIRIzI0VFVEVUMgAzNAASMxIzMSMRM0IiIiIzMiEBJFVUJVREIBNFAAIzMzMQEzIzRGiZdDQxEREiRVREMzRDI0MAAjMyAzEiEzNI3M3Nx0MzIiNFVUVTRENVUwETMhMzERAAM1jM3dzNY1UiJFVVI1VVNERTE0MzIjMAEAEzR4iIis2TRVRVNVUiQyRUI0MzMzIzNDARAURpiHZovWIjQzVVVTJBFERERCERESMjMiIiRYmXmHi8Q1RTI0VVNDEjNDIyMRESQyRFQiNFiHZ2aJZFUyRDNVVUU0IVQhASIiNEM1UxE0WIh3iYdVVCA1VVVTI1REVTETNEVUMzVFMjRXmYiJhFQiESRVVVQ1RDJVQzVDNEISRDVTRmeZmJqFVVQhRVRVVEVTQiNFQyI1UyNCNWeKeJmXiXdlVURVVFVUVUNDEDQyI0VVNVab3/+mqZd3jLl2ZUVVVVVVVEQTQyU1VUVpzv/u76VoiJWu7/2nZVVFVVZVVCRENGVDNI3+7u7uynd2Wc7d7v/ZRVVVVDRUQwJEVURFru7u7u7/qZh67d3d7u50RVVDM0QyEjNlMzXP7u7u7u/IeIru3u7t7pRFVVQiNDEABFU0Rt/u7u7u/9mYi+7e7u7ulUVVVTREQQAEVURI7+7u7u/aiIir7t7u7u6VRVVFVCRCAAVVRFru7u7u/rmImqru7u7u7oREVERUJEIRFFVEbP7u7u79qpqqq+7u7u7uhERURUVEQyMlVDR9/u7u7v28/8q77u7u7v6VVlVUNFVTMzQyETMyEQAANFVDNFQhAAE0I0VVUyIRATISMjMyMyEBEjMjQ0RFVDEAE0RFVFVVQhEAIzEAEzQyASMzMhMzRDI0QhEjMjRUVURVQyADM0ABMzEjMhIxEzQxIhIjMyIQE0VVQlVEQgE0UAAjNDMxATMjNDV3dkNDERESJFVEQzNEMjQwACMzIDMSITM0jM3d2mQzMiI0VVRVNEQ1VTARMyEzMRIAAzWdzd3M1EVSIkVVUjVVU0RFMTQzMiMwAQATNHiZmazZNFVFU1VSFDJFQjQzMzMjM0MBEBRGmIdmm9YiNDNVVVIkEUREREIRERIyMyIiJFiZiYabtDVFMjVVU0MSM0MjIxERJDJEUyI0WIdnZopjVTJUM1VVRTQhVCEBIiI0QzVTETRYh3d5iFVUIDVVVVMjVERVMRM0RVQyNUUyNViYiImUVCIRJFVVVDVEMlVDNUM0QhJENVNFWJmIipZVVCFFVFVURVNCI0VDMzVTI0I1Z4p5mZeJdlRVRFVUVVRVQ0MQNDIjRVU1Zpvf/piZl3eLmFVVRVVVVVVURBNDJTVVRXrf/+7upIiIla7/6nZkVUVVVlVUI0Q0ZUM1ru7u7u65Z3ZZ3t3v/ZU1VVVUNFRDAkRlREbO7u7u7v+6qHre3d7u+1RFVUMzRDISM1UzSO7u7u7u76iZit7e7t3tZEVVVCI0MQAEVTNJ7u7u7u7/uqer3t7u3u1kRVVVNERBAARVRFv+7u7u/rmIi7re3u7u7WRFVUVUJEEABVVEfe7u7u79qImqmu7u7u7sZERURFQkQhEVVUSf7u7/7/ypmprL7u7u7vtURERFRURDIiVUNc/u7u7u/a3+vMvu7u7u+1REVVQ0VVMjNDIQMzIRAAA0RUM0VCEAATQjRVVTIhEBMhIyMzIzIQESMyNDREVUMQATREVUVVVCEQAjMQATNDIBIzMyEzNEMjRCESMyNFRVRFVDIAMzQAEzMSMyEjETNCIiEiMzIhASRVVCVURCATRQACMzMzEBMyM0Rnh2Q0MRERIkVURDI0QyNDAAIzMgMxIhMzSczd3aZDMyIjRVVFU0RDVVMBEzITMhEgADNa3N3czDRVIiRVVSNVVTREUxNDMyIzABABNFeJmIrNYkVUVTVVIUMkVCNDMzMyMzQwEQFFeYh2abxCI0M1VVUyQRREREQhEREjIzIiIkWJiJhpuTNUUyNVVTQxIzQyMjEREkMkRUIjRoiGdmiVRVMkQzVVVFNCFUIQEiIjRDNVMRNFiId3mHVVQQNVVVVCNURFUxEzRFVDI1RTI0WJmIiZVUIhEkVVVUNUQyVUM1QzRCEkQ1U0ZomYiKllVUIUVUVVRFU0IjRUMzNVQjQkV3mnmZl3l2VFVEVVRVVFVDQxAzMiNFVTVnrO/+iJmHd5yYVVVFVVZVVVREE0MlNVVFi+//7u6UiIiFrv/pZlVVRVVWVUQjRDRlQzXO7u7u7rlndVne3e/9hEVVVVQ0VEMCRFVESO7u7u7u/7qoe93e7u74REVVQzNEMhIzVTNK/u7u7u7vuJma3t3u3vpURVVUIjQxAARVNFv+7u7u/+6qqIve3u7e+1RFVVU0REEABFVEbP7u7u/KmZmKy97e7u76VEVVRVQkQQAFVUWf7u7u78mImruq7u7u7vlURFREVCRCERVVRc/u7v7vyprMurvu7u7u+EREREVFREMiJVQ3/u7u7u/az/68y+7u7u75RERFVDRVUyM0MhAzMhEAADRVQzRTEQABNCNFVVMiEQEyEjIzMjMhARIzI0NERVQxABNERVRVVUIRACMxABM0MgEjMzITM0QhNEIRIzI0VFVEVUMgAzNAATMxIzISMRNERFVDIzMiEBJFVUJVREIBNFAAIzMzMQEzI0erzdt0QxEREiRVREMzRDI0MAAjMyAzEiE0aczM3MtUMzIiJFVUVTRENVUwETMhMyESABV3mamZu2JFQiJFVVI1VVNERTE0MzIjMAEAFoeHdmaaUiRVRVNVUhQyRUI0MzMzIzNDARAVeJmHh3hCIjQzVVVSJBFERERCERESMjMiIjVoiXeGdjI1RTI0VVNDEjNDIyMRESQyRFMiRWiJh2ZlNFUyRDNVVUU0IVQhASIiNEM1UxE0WJmHiXVlUxA1VVVTI1REVTETNEVUMzVVMkVpmYeJhFQiECRVVVQ1RDJVQzVDNUISRDVUeXmal5qGZlQhRVRVVEVTQiNFQyM1VCNUaKzumJmXiZuXZkRVVFVUVUNDEDQzI0ZVR5vv/++1iYiHvu/Kl0VVVVVVVEQTQyU1VUa//+7u78dGd1fN3u/8hVVFVVZVVCNENGVTR97u7u7u/6mHat3d3d7mNVVVVDRUQwJEVURa7u7u3u7vyYib7d7t3flERVVDMjQyEjNVM1v+7u7u7u7piavt7u3e+URFVVQiNDEABFUzW/7u7u7u7uqZm+7e7u76VEVVVTNEQQAEVURs/u7v/t7u7Jmr7t7u7vpURVVFVCRBAAVlRY/u7vyqzu7trLvt7u7u61RFVERUJEIRFVVFr+7vyZq97u7Lq+7u3d7sVEVUVUVEQiIlVDbf7v3Kms7u7sqr7u7cu7pkRFVVNFVTIzQyETMyEQAANFVDNFMRAAE0I0VVUyIRATISMjMyMyEBEjMjQ0RFVDEAE0RFVFVVQhEAIzEAEzQyASMzMhMzRCEkQhEjMjRUVURVQyADM0ABMzEjMxIxFEZ4iXZDMyIQEkVVQlVEQgE0UAAjNDMxATMke93c3aRDERESJFVEQyNEMjQwACMzIDMSIUer3d3MuVQzMiIkVVRVNEQ1VTARMyEzMRIAKKmYh3eYMkVSIkVVUjVVU0RFMTQzMiMwAQAomIh2ZochJFVFU1VSFDJFQjQzMzMjM0MBECeZmYd3dCIiNDNVVVIkEUREREIRERIyMyIiN4iIh2ZkIjVFMjRVU0MSM0MjIxERJDJEVCJFeImHZmU0VTJEM1VVRTQhVCEBIiI0QzVUITVomZeJdWVTEDVVVVMjVERFMRM0RVQzNVUzR3mZl5mDVCIRJFVVVDVEMlVDNUM1QhJENmesmZmXmpmHZDJFVFVURUNCI0VDMzVUI1V63++3mYeZvty5dlVUVVRVQ0MQNDMjRVVYvf/u7tdneHjO3u7bdVVVVVVURBNDJTVVRs/+7d3u2WZlR93d3e7mVUVVVlVUI0Q0ZVNH3u7u3e7vuIiL3d3d3ec1VVVUNFRDAkRlRFnu7u7e7u7ZiJvt3d3d+ERFVUMyNDISM2UzWv7u7u7u7uqIm+3d3e74REVVVCI0MQAEVTNb/u7u7u7u7Imr7d7u7vlURVVVM0RBAARVRGz+7u7u7u7tq6vt7u7u+lRFVUVUJEEABWVEj+7v/u7u7u26q927zv7sVEVVRFQkQhEVVUSf7u/L3+7u7su73cuqzuxURVVVRURCIiVUNb/u+5m+/+7u27vtypmrzGREVVU0VVMjNDIRMzIRAAE0RUM0UyEAATMjRVVTIhEBMhIyMzIzIQESMyNDVVVVMQATREVUVVVCEQAjMQATNDIBIzMyFFepmYhCESMyNFRVRFVDIAMzQAEzMSMzEjI3nN3dzHQzIhASRVVCVURCATRQACM0MzEBNJzM3d3LckMRERIkVURDM0QyNDAAIzMgMxIjrcuYd2dkRDMyIjRVVFU0RDVFMBEzITMxEQGMyoh2ZmMiRVIiRVVSNVVTREUhNEMyIzABAXy5iHh3UhEkVUVTVVIUMkVCNDMzMyMzQwEQSZiHeIdSIiI0M1VVUiQRREREQhEREzI0IiI3mIiIdlMiNUUyJFVTQxIzQyMjESEkM0RUI0WJmYh2ZTRVMkQzVVVFNCFUIQEiMjVDRVQhRomZmImGdkMgNVVVUyNUREUxE0RFVDM1RlatmZmXmpqpZTEkVVVUNUQyVUM1QzVCI1Vpzu63mYiqre7ttkVUVVNFU0IjRUMzNVQ2m97u3vhoeIm93d7udVRVVFVDQxAjMyNGZY3/7t3e+mVmWM3d3d6VVVVVVVREE0MlNVVH3u7t3d7vyYiWzt3d3qVVRVVWVUQjQzRlU0ju7u7t3d7peJrd3d3ftTVVVVQ0VEMCRGVEWv7u7u3u7uuJq+3d3u7WNFVVQzI0MhIjVURs/u7u7u7d7au73u7u7uZEVVVUIjQxAARVRH7+7u7v7t3tqqqqrP7u5kRVVVUzREEABFVEj+7u/+7+7e7Ly6mJ7u74REVVRVMkQQAFZUWv7u7/7v/u7tzbuYnu7vxkRVVEVCRCERVVRb/u7/////7u3Nvuuu7u/XRFVVZEREIiJVQ23+7+3v///u7by//d3u7YREVVVTRVUyM0MhEzMhEQATRVQzRTIQABMyNFVVMiEQEyEjIzMjMhARIzJFWId3YxABNERVRVVUIRACMxABNEQgEjMzImiszdy2MRIzI0VFVEVUMgAzNAATMxIzMSMnrNzM3MYzMyEBJFVUJVREIBNFAAIzQzMQE23cy6mIdCQxEREiRVREMjRDI0MAAjMyAzEiXNy5h2VVNEMzIiJFVUVTRENUUgEjMiMzESBMzKiIh3YyJFUiJFVVI1VVNERSE0QzIjMAIDmqmId4dSESRVRVNVUhQyRUI0MzMzM0NDARBJmYh3h1IiIjQzVVVSJBFERERCESETMjQiMjaZmYeHUyI1RTIkVVNDEjNDIyMRISRDRVQjVomZmHVlNFUyRDNVVUU0IVQhASMzNVRFVDSJiZmXiZiHZCA1VVVTI1RERTETRFVUM0VnnO6ZmYeanO3KYiRVVVQlRDJVQzVDRUMkeL3u77aYiJqs3e7nRVRVVEVDQiNFQzM1VHre/u3e2EZ3aa3d3etlVFVUVUNDECMzM0Zn3+7t3d77d3eYvt3d7VVlVVVVVEQTQyVFZUru7u7t3d+4eJa+3d3tZFVGVlZVRCNDNGZTbP7u7u3t3umJq97d3u5kNVVVVDRUQwJEZUSO7u7u/u7e65u73u7u74Q0VVVDMjQyEiRlNa/u7u7v7t3smrurvN7vlERVVVQiNDEABFU2z+7u7u/+7e6727qYrd7VRFVVVTNEQQAEVUjv7u7+7//u7tzsupit3vhERVVFVCRBAAVlWe7u7/////7uzezuyt7u61RFVURUJEIRFVVJ/+7v/////u7N7P/u/u/HREVVVkREQiIlVGzv7u7v7d7/7s3r/+/t23RERVVVNFVTIzQyETMyERABNVVVVmQhAAEzI0VVUyIRATISMjMyQyEBEjM1eb3MulEAE0RFVFVVQhEAIzEAEzRCATMzQVm83MzMgxEjMjRUVURVQyADM0ABMzEjMxI0zdzMu7pTMzIQEkVVQlVEQgE0UAAkNDQxAUfczKh2ZkJDERESJFVEQyNEMjQwACMzIDMSNt3cmHd2Y0QzMiIkVVRVNEQ1RTASMyI0MRIG28uYdndjIkVSIkVVUjVUU0REITRDMiMwAhKJmZiGiGIRJFVFU1VSFDJFQjQzMzQzREMCIEmZmYd3UiIiNDNVVVIkEUQ0REISISMyNDIzR5mZmHdTIjVFMiRVU0MSM0MjIxIhJENFVDWImZmZdWZUVTJEM1VVRTQhRCECIzM1VEZme+uZmYd6q8p1IDVVVVMjVERFMRNFVVQ0aK3/7XmYh3qc7u2CJFVVVDVEMlVDNURFRHne7u3upXeGipzd3sVFVFVURVNCI0VDMzVp7/7u3d7HVneKrd3d11VUVVRVQ0MQIzMzRnz+7u7t3fyXeKmu3d3oRVVVVVVUQxNDJUVlju7u7u3d3qeJp67d3uhUVUZWVlVEI0M0ZlXP7u7u/t3eyJq83t3u6VQ1VVVUNFRDAkRlSO/u7u7v7d7Zm8zO7v/qUzRVVUMyNDISJGVa/u7u/u/u3eur3My7zNtTRFVVVCE0MQAEZW3+7u/+//7t7b3tzLmIq5VFVVVVM0RBAAVVf/7u/////+7tzv3dy5irt0RFVUVUJEEABWV+/u//////7d3O/e/+3MyVREVVRFQkQhEVVZ/+7/////3czM787/7+7nRERVVWRERCIiVVv+7u7v/9u7zN3uzv7u24VERFVVU0VVMjNDIRMzIREAFFZ5qqqEEBATQjRVVTIhEBMhIyMzJDIQESREet3dzNoxETREVUVVVCEQAjMQAjREIBMzNDrdzN3d2DESMyNFRVRFVDIAMzQAEzMSNDEkftzMqHZ1Q0MhASRVVCVURCATRAACQ0NDERWd3MuHdmUkMRERIkVURDI0QyNDAAIzMgMyJK3dyoiHdkRDMyIiRVVFUzRDVFMBIzIjQxEgbJmZiGZ2MSRVIiRVVSNVRTREQxNEMyMzACE4qJmYdnUhIkVURTVVIUMkVCNDMzRDNEQxIiSZmZl3dCIiI0M1VVUiQRRDREQhIiIzJEM1d4mZmYdlMiNUUyJFVTQxIzQyMjIiI0Q1Z4vsiYiIeXZlVVMkQzVVVFNCFEIQIjM0Zni9/+54iHhaqs7IQhNVVVUyNUREUxE0VWeK3+7d7qV3iEmpve61EkVVVUNUQyVUM1REa+/u3d3e11Z2i6nN3dc0VUVVNFQ0IjRUMzSe7u7u3d3th3nNut3d6VVVRVVFVDQxAjMzRb/u7u7t3d6ois2p3d3pZFZVVVVVRDE0MlRY3+7u7u7d3smJzpnt3elVRVRlZWVUQjQzVmr+7u7u7+3d6ord3e3e6VRDVVVlQ0VEMCRGfP7u7u7v/t3sq93M7u76VDNFVVQzI0MhIkaO/u7//+//7e673szu7v10REVVVUITQxAARp7+7v/////+7bvdze7u7oZVVVVVUzREEABWnv7u7/////26qq3N7v/uyYh1VVRVMkQQAFa/7u7u/+7/66mZzs3v//7cqYd2VEVCRCERV7/u7u7////rqpvuzv///+2od3ZVZEREIiJVff7u7v//7u3Mzu7N3d///rh2VVVTRVUyM0MiEzMhEQAUVomqqoQQEBNDNFVVMiEQEyEjIzMkMhERJEWK3d3M2kERNERVRVVUIRACMxABNEQgEzM0St3M3d3ZMRIzI0VFVEVUMgAzNAATMxI0MSSO3MyodnVDQyEBNFVUJVREIBNFAAJDQ0MRFa3cy4d2ZSQxEREiRVREMjRDI0MAAjMyAzIkvd3KiId2NEMzIiJFVUVTRENUUwEjMiNDESB8iZmIZnYxJFUiJFVVI1VVNERTE0QzMzMAITmYmZh2dSESRVRVNVUhQyRUI0MzNEM0RDEiNZmZmXZ0IiIjQzVVVSJBFENERCIiIjMkQ0enmZmZh2UyI1RTIkVVNDEjNDIyMiIjREZ4vvqZiId3ZmVFUyRTNVVUU0IUQhAiMzR3nO/+7XmId2uqzJZCE1VVVTI1RERTETRVac7+7d3uhXeHWqnO7pQSRVVVQ1RDJVQzVEWe7u7d3d7IeHa7qc3exiRVRVVEVDQiNFQzRt7u7u7d3v2Zmt263d3XVVVFVUVUNDECMzNI7u7u7t3d7amb3prt3dlkVlVVVVVEMTQyVGvu7u7u7d3eyqreiu3e6VVFVGVlZVRCNDNWje7u7u7+7t7qm93d7e7pVUNVVWVDRUQwJEau7u7u7u/+7uy93s3u7vpUM0VVVDMjQyEiR8/u7u/+7v/u7sveze7u/GRERVVVQhNDEABHz+7u7//v//7bmZvN7u7udURVVVVTNEQQAFfP7u7u7+7//LqIrc3u7/+XZVVVVFUyRBAAae/u7u7u7u78uprOze7v7//ZmWVURUJEIRFY3+7u7u/+/v3d3e7O7v///+yqqXZ0REQiIlae/u7u/v/e7/7v7s3d7///7KmYd2RFVTIzQyITMyERABRWeJqYcxAQE0M0VVUyIRATISMjMyQyEREkRXrd3d3aMRE0RFVFVVQhEAIzEAE0RCATMzQ63czd3dlBEjMjRUVURVQyADM0ABMzEjQxNJ7czKh3hTNDIQE0VVQlVEQgE0QAAkNDRBEVvdzLh3ZkJDERESJFVEQyREMjQwACMzIDMiTN3cmId3ZEQzMiIkVVRVM0Q1RTASMyI0MSIZuZmYdmdjEkVSIkVVUjVUUkRFMTRDMjMwAhSpiZmHZ1IRJFVFU1VSFDJEQjQzM0QzREMSI1mJmYd3QiIiNDNVVVIkEUREREIiIiMyRDR6eYmZmHZTIjVFMiRVU0MSM0MjIyIiNERni++JiIh1RWVEVTJEM1VVRTQhRCECIzNXec7+78aXd3i6mYhUITVVVVMjVERFMRNFV6zv7d3e12d4dqqc7bYxJFVVVDVEMlVDNURb/u7d3d7qdnZbuqzd61JFVFVTRVNCI0RDNH7u7u7d3e+4eK3ard3sZWVUVVRVQ0MQIzM1r+7u7u3d3smIremu3e2FRWVVVVVUQxNDJUfP7u7u7t7d65it6K7d7pVVVUZWVlVEI0M1au7u7u7u7u7tmb7s3u7ulVQ1VVZUNFRDAkR87u7u7u7/7u+6vuze7u+lQzRVVUMyNDISJJ7+7u//7u///9qb297u78ZERFVVVCE0MQAFnu7u7///7//sqJrb3u7u51RFVVVVM0RBAAWe7u7u7u7v78qojNve7u/3RURFVUVTJEEABr/u7u7u7/7v27q+6+7u/v13ZVVURFQkQhEVn/7u7u//7+////7r7u7////ZmXZWRURCIiV77u7u7//97v/u7uzu7v////26qZZVVVMjNDIhMzIREQFFVnd3ZSERATQzRVVTIhEBMhIyMzJEIRESREas3e3cgxETREVUVVVCEQAjMQATREIBMzNCi8zN3d2kESMyNFRVRFVDIAMzQAEzMSNDE0ftzMuqqlQ0MhATRVVCVURCATRQASQ0NEERWtzMqHZWQkMRERIkVURDI0QyNDAAIzMgMyNM3dyYiJdkRDMiIiRVVFU0RDVFMBIzIjQxIim5qph2d1MiRVIiRVVSNVVTREUxNEMyMzACFKiJmYZnUhEkVUVTVVIUMkRCNDMzRDNEQxIiaZmZh3dCIiI0M1VVUyQRREREQiIiIzJEM1ZpiZmYdlMiNUUyJFVTQxIzQyMjIiI0RFZ4romIiZVFZTRVMkQzVVVFNCFEIQIjM0Z3i+//p5iHd7qXh1QhNVVVUyNUREUxE0VWic7+7e7WiHiFqqzbhDEkVVVUNUQyVUM1RFnv7t3d7uhGd1i6rN77UkVUVVRFU0IjREQ0be7u7t3e7qiHjdq93d2FZVRVVFVDQxAjMzSP7u7u7d3eyHm96L7d3pZFZVVVVVRDE0MlRa/u7u7t3d7ZmK3nvt3epVVVRlZWVUQjQzVo3u7u7u7t3eyoruze3u62VEVVVlQ0VEMCRGru7u7u7+7u7prN697e77VDNFVVQzI0MhIkjP7u7//u/u7vy77r3u7u10REVVVUITQxAAWO/u7v//7//u7KrNve7u74VEVVVVUzRDEABa7u7u///u//25ib2+7u7vhFVEVVRVMkQQAGv+7u7u/u7v66mJ3b7u7++lRERFREVCRCERa/7u7u7u/+/suqvuvu7v7/yGVVVVVFREIiJY7+7u////7u3cze7O7v////2qmHZTRVUyM0MhEzMhEQAUVWZmZkIQEBNCNFVVMiEQEyEjIzMkQhERJERpvO3ctiERNERVRVVUIRACMxABNEQgEzM0KLzd3MzIMRIzI0VFVEVUMgAzNAATMxJEMTR+3MzLu6UzQyEBJFVUJVREIBNEABJEQ0QRFZ3MyYdmYyQxEREiRVREMjRDI0MAAjMzAzI0vd25h3d1NEMyIiJFVUVTRENUUwEjMiNDEiKqq6h3Z3UxJFUiJFVVI1VVNERDE0QzMzMAIUmJmYdohSESRVRFNVUhQyREI0MzNEM0RDEiFpmZmHd0IiIjQzVVVSJBFENERCIiIjQkQzRVmZmZd2UyI1RTIkVVNDEjNDIyMiIjRDVnd8iYmZl0VlNFUyRDNVVUU0IUQhAiMzRWZ4vv+4mId3upeHVCE1VVVTI1RERTETRVZ3nO/u7uaIeIWqnNt0MSRVVVQ1RDJVQzVER77+7d3u6EZ4Zrqs3vxiRVRVU0VDQiNEQzRa/u7u3d7tl3Z82r3d3oVlVFVUVUNDECMzNG7u7u7t3e/Iia3pvt3epkVVVVVVVEMTQyVFj+7u7u3e3uqXree+3d6lVVVGVlZVRCNDNWa/7u7u7u3e65m97N7u7rZURVVWVDRUQwJEaO7u7u7v7e7uqr3r3u7vtUM0VVVDMjQyEiR7/u7v/+7+7u/Kvuve7u7XQ0RVVVQhNDEABHz+7u///v/u7+ve697u7vhURVVVVTNEMQAFjf7u7//+//7ty7zb3u7u+EVURVVFVCRBAAae7u7v//7//tuqrNvu7v76VURFVURUJEIRFa/u7u7u7u/9uZmu7O7v7v6ndlVVVUVEQiIljf7u7v//7/y6ms/s7u///+yqlmVVNFVTIzQyITMyERABNVVTRVQhAQE0M0VVUyIRATISMjMyQyEREjM0eZmYdTERE0REVFVVQhEAIzEAE0RCATMzQli83dzIUxEjMjRUVURVQyADM0ABMzEkQxNHvMzd3cgzNDIQE0VVQlVEQgE0QAAkNDRBEVrcy5h3dyJDERESJFVEQyREMjQwACQzMTMjONyph2ZmM0QyMSIkVVRVM0Q1RTASMyI0MRIZ3KmHh4dTEkVSIkVVUjVUUkREMTRDMjMwAhWpmId3dkIRJFVFU1VSFDJFQjQzM0QzREMSImmZiHd1MhIiNDNVVVMkEUQ0REIiIiMyNDIzSJmYd3VTIjVFMiRVU0MSM0MjIyIiNENVZSV4mZmIRWU0VTJEM1VVRTQhRCECIzNFVFZme8iZmIaamHdUIDVVVVMjVERFMRNFVVQ0ab3u6JiIhoqaymUxJFVVVDVEMlVDNURFVove7u7paHiFepzu/YNFVFVTRVNCI0RDM0aN7u7d3uxlZ2a6rd3exlVUVVRVQkMQIzM0V77u7u3e7tiHitqd3d3YRWVVVVVkQxNDJUVn7u7u7d3e6oib2p7d3udUVUZWVmVUI0M1ZVn+7u7u3u7tmIzdzu7e6FQ1VVZUNFRDAURVa/7u7u7t7u+Yrd3O7u7oQzRVVUMyNDISJFR9/u7/7u7u7sqt3M7u7vlURFVVVCI0MQAEVZ7+7v/u/t7u673dzu7u+mRFVVVVM0QxAAVVrv7v//7/7u7szu3Ny83pVVRFVUVTJEEABVa////////+7u7N7c3bmZlVREVVRFQkQhEVZ8/u///////u7s3t3+ypiWVURVVVRURCIiVY3+7u7///7t3dze3v/9uZZERVVVU0VVMjNDIhMzIREAE1RUM0VCEBATQzRVVTIhEBMgIyMzJDIRESMzRVZmVEMQETRERUVVVCEQAjMQATREIBMzNCN6u8unRDESMyNFRVRFVDIAMzQAEzMSNDEjSLzMzMxjM0MhASRVVCVURCATRAACM0NEERWsvMy7mYIkMRERIkVURDJEQyNDAAIzMwMxI4y5h2ZnhDRDIhIiRVVFUzRDVFMBIzIjQxEhfKiIh3h1MSRVISRVVSNFVSREQhNEMyMzACFbmYiId1MhEkVUVTVVIUMkVCNDMzRDNEQwIkmYiIh2QyIiI0M1VVUiQRRDREQiIhIzI0MjJYmYh3ZVMiNUUyJFVTQxIzQyMjIiE0Q0VUI1eZmHc1ZTRVMkQzVVVFNCFEIQIjM0VURmQ1iJmZh3qodlQgNVVVUyNUREUxE0VVVDNGaK3YmZmHepm5ZTEkVVVUNUQyVUM1REVTNYrO7up5iIdrm+79pEVUVVNFU0IjREMzNWec7u7e7GZ4hXut3d35ZVRVVFZCQxAjMzRGfP/u7d7tl3d3yo3d3exVZVVVVWRDE0MlRVWO7u7t3e77h4rbnt3d7HRVRlZWZVQjQzVlVb/u7u7d3u2Zm93O7d3tZEVVVlQ0VEMCRFVG3+7u7u3u7rmc3c7u7u5kNFVVQzI0MhIkVUff7u7v7u7uya3dzu7u74REVVVUITMxAARVSe/u7u7+7u7szd27ze/vhEVVVVUzRDEABFVa/u7v7v/u7uy93KmJrN51VEVVRVMkQQAFVWv+7v/+//7u7s7uu5iK3sZERVVEVCRCERVUbP7v/////u//3u3f26zex1RFVVVFREIiJVSN/u//////7//d7e//7u10RFVVVTRVUyM0MhEzMhEQATRFQzRUIQABNDNFVVMiEQEyAjIzMkMhERIzNENVVFQxABNERFRVVUIRACMxABNEQgEzM0Imd4h1NEMRIzI0VFVEVUMgAzNAATMxI0MSM2vN3MyUMzQyEBNFVUJVREIBNEAAJDQ0QRFHrM3dy8giQxEREiRVREMkRDI0MAAjMyAzIje6mId3mUNEIjEiJFVUVTNENUUwEjMiNDESGLmIdmaIUxJFUiJFVVI1VVJERCE0QzIzMAIVuZmYd3ZCESRVRFNVUhQyRUI0MzM0M0RDASWYiIhmZTIiIjQzVVVSJBFENERCIiETMjQyM3mYmHZlUyI1RTIkVVNDEjNDIyMiISRDRVQjV5mYdzVlNFUyRDNVVUU0IUQhAiMzNVRFVCJYmZh3aqdmVCA1VVVTI1RERTETRVVUM0VWWKiZmYhqmJdUMSRVVVQ1RDJVQzVERUMjVXrO6omYiGuc7uylRVRVU0VTQiNEQzM1VEab3u7taIiXWa3d3u51VFVUVUJDECMzM0Znrf/u3u2EZ3WJnd3d3oVlVVVVVEMTQyVFVVrv7u3e7tqIidqe3d3fpVVGVlZVRCNDNWVTbP7u7t7u/ZiK3c7t3e+lNVVWVDRUQwFEZUR9/u7u3e7vuZvczu7u7sZEVVVDMjQyEiRVRI7u7u/t7u7arN3P/+7u10RVVVQhMzEABFVEn+7u7v7u7uu83Kqs7u7oRVVVVTM0MQAEVUW/7u7u/u7u7bzLqHjP7sdURVVFVCRBAAVVRr/u7/7/7u7+3e26md7u6VRFVURUJEIRFVVGv+7////+7v/d7e/L7u79dUVVVUVEQiIlVEfP7v/////u793t7//d7rdUVVVVNFVTIzQyETMyERABNEVDNFQhAAE0I0VVUyIRATICMjMyQyEREjMjQ0RFVDEAE0REVFVVQhEAIzEAEzRCATMzMhREVCE0QhEjMjRUVURVQyADM0ABMzEjMxIyN4mZhkIzNDIQEkVVQlVEQgE0QAAjNDQxATWczMzMxhJDERESJFVEQyNEMjQwACMzIDMSJazNzLvKQ0QiMRIkVVRVNEQ1RSASMyI0MRIGqYiHeLpjEkVSIkVVUjVVUkREMTRDMiMwAhWomHdnqUIRJEVEU1VSFDJFQjQzMzMzREMBEpmad3aXQiIiNDNVVVIkEUQ0REIhIRMyNCI0iIl2ZnZTIjVFMiRVU0MSM0MjIyIhJDJFVCNomIZnVWU0VTJEM1VVRTQhRCECIzI1U0VUIUeZh3eKlmZUIDVVVVMjVERFMRNFVVQyNVVCV5mYd5qWZUMxJFVVVDVEMlVDNURFQyNENWaamZmHmpzcuXVVVFVTRVNCI0RDMzVUI0NYvvyJmYiJve7v/rZUVVRWQkMQIzMjRmVGed/+7oeYmFe+3d3e6mVVVVVkQxNDFTVVRYvv7u7upkd1V77d3d3sZUZWVlVUI0M0ZVM1v+7t7u79mIms3t3d7u1lVVZUNFRDAURVREbP7u7e7u+4iaze3e3u7oRVVUMyNDISJFVDRs/u7u7u7tqau97u7u7upVVVVCEzMQAEVUNH3+7u7e7u65q7zd7+7u7HVVVVM0QxAARVREff7u7+7u7turvMur3/7tdFVUVTJEEABVVER9/u/+/u7u7Lu8ypia7ux0RURFQkQhEVVUNH3+////7u7tu83bqYne7+hVRVRURCIiVUQ0ff7////u7v7Lz//sq+7utkVVU0VVMjNDIRMzIREAE0RUM0VCEBATMjRVVTIhEBMgIyMzJDIQESMyNDREVUMQATRERUVVVCEQAjMQATNEIBMzMyIzNEIjRCESMyNFRVRFVDIAMzQAEzMSMzEjIlZmZUIjMzMhASRVVCVURCATRAACM0NDEBM2m83culEkMRERIkVURDI0UyNDAAIzMgMxIjjM3dzMxTRCIhEiRVVFUzRDVFMBIzIjQxEgJ5mYh5vHMSRVIiRVVSNVVSREQxNEMyIzACBKiHdmerYhEkVURTVVIUMkVCNDMzMzNEQwESeal4h4pSIiI0M1VVUiQRRDREQhEhEzI0IjNomXZmZ1MiNUUyJFVTQxIzQyMjIiEkMkVUI2iZh2Z2ZTRVMkQzVVVFNCFEIQIjMjVTRVQhR5mHd5qFZlQgNVVVUyNUREUxE0VVVDM1VUJGiYh3moVlMyEkVVVUNUQyVUM1REVDI0Q1U2eJmYeqmqmGU1VUVVNFVEIjREMzNVQjQkWJy4mZh5m+7u7bl1RVVFZCQxAjMyNGZTVVnO/+eJiJZ87d3u7sdVVVVWRDE0MVNVVFZ67+7u6lWJZHzt3d3e6VRlZWZVQjQzRlQzSO/u7u79qZiIve3d3e7qVVVlQ0VEMCRFVERZ7u7t7u/7mJq+3d7e7vxUVVQzI0MhIkVUM1ru7u3u7vyYib7d7u7u7XRVVUITQwAARVQzW/7u7t7u7rmqvt3u7u7ulVVWUzRDEABFVDRb/u7v7u7uyqu+3d3v/u61RVRVQkQQAFZURGv/7v/u7u7qmb7d3Lvv7qZFREVCRCERVVQ0W+3d//7u7uy7vu3cqZre/WRFVFREIiJVQzNZqrzf/+7u7bu+7uypiKzbZFVTRVUyM0MhEzMhEQATRFQzRTIQABMyNFVVMiEQEyAjIzMkMhARIzI0NERVQxABNERFRVVUIRACMxABM0QgEzMzITM0QiNEIRIzI0VFVEVUMgAzNAATMxIzMSMhREIjISMzMyEBJFVUJVREIBNEAAIzQ0MQEzJGeJl1QSQxEREiRVREMjRTI0MAAjMyAzEiFIvMzMzHNEIjEiJFVUVTRENUUwETMiNDESADnMzLvMtRJFUiJFVVI1VVNERDE0MzIjMAEASIiHdoulESRFRFNVUhQyREI0MzMzM0NDARA4iYd2aZUhIjQzVVVSJBFENERCESETMjQiIjeZl4hohCI1RTIkVVNDEjNDIyMiISQyRFQiVoiHZmZlNFUyRDNVVUU0IUQhAiMyNVNFVCE2iId3iYZmVCA1VVVTI1RERTETRFVUMjVVMjV5mHealVUyISRVVVQ1RTJVQzVDRUMiRDVSRWmZh5qXZlQyRVRVU0VUQiNEQzM1VCNCNFRoeZmXiZuph2ZlVFVUVkNDECMzI0ZlNENnjN6JmZiHru/+25dlVVVVZEQTQxU1VUVWab7/77SZiYWu3e7u/7ZGVlZlVCNDNGVDNFjv/u7vuEd2Sd7d7d3e11VWVDRUQwJEVUREa/7u7u7uuZh67t7u7u75VVVDMjQyEiNVMzR9/u7e7u+4eIre3u7u7vtlVVQhNDEABGUzNH7+7u7/7uqIm93e7u7u7nRVVTNEQQAEVUREjv7/7czu6omb3t7u7u7vhFVFVCRBAAVVREWO7sqrvO7siave3u7u7u+lRERUJEIRFVVERH3suYqs7u66q97e7u7u7udEVVVEQiIlVDM0jey5is3u7sqr3u7u7u7u/4RVNFVTIzQyETMyERABNEVDNFQhAAEzI0VVUyIRATICMjMyQyEBEjMjQ0RFVDEAE0REVFVVQhEAIzEAEzRCASMzMhMzRCI0QhEjMjRUVURVQyADM0ABMzEjMxIyFDQiIhIzMzIQEkVVQlVEQgE0QAAjNDMxATMjRVZmRCJDERESJFVEQyRFMjQwACMzIDMSITWKrN3MhUQiIRIkVVRVNEQ1VTASMyI0MREAFpzM3czIIkVSIkVVUjVVU0REMTQzMiMwAQAmiZmIebkxJEVEU1VSFDJFQjQzMzMjQ0MBECd4h3ZnqDEiNDNVVVIkEUQ0REIRIRMyNCIiNXmYiIeHMjVFMiRVU0MSM0MjIyIhJDJFVCJEaIh2ZmZEVTJEM1VVRTQhRCECIzI1U0VUITVoiHeJlmZUIDVVVVMjVERFMRNEVVQyNVUyNFiZh4qVVTIhJFVVVDVEMlVDNUNFQyJENVJFV5mHmpdmVDJFVFVTRVNCI0RDMzVUI0I0VFZnqZh5iZd2VWVUVVRWQ0MQIzMjRWU0Q1VprKepmHeM/9upZmVVVVVkRBNDFTVVRVVXe+//1omYlnzu7//9lUZWVmVUI0M0ZUM0Vq7/7u/IR4hnre3t3e75VVZUNFRDAkRVQzRX7+7u7u65iGje3e7u7vtVVUMyNDISI1UzM1n+7u7u79qYit7d7u7u7nRVVCI0MQAEVTM0a/7u7v//6niL3t7u7u7vlFVVNERBAARVNERs/u/u3MzaiZre7u7u7u/FREVUJEEABVVERGz+7syqvNyYmt7u7u7u7tZERFQkQhEVVEREbP7typmazJq73t7u7u7u+VRVVURDIzVUMzN8/u3Kmr3uy6rO7e7u7u7vhEU0VVMjNDIRMzIRAAE0RUM0QyEAATMjRVVTIiEBMgIyMzIzIQESMyNDREVUMQATRERUVVVCEQAjMQATNEIBIzMyEzNEIjRCESMyNFRVRFVDIAMzQAEzMSMzEjIUNCIhEjMzMhASRVVCVURCATRAACM0MzEBMyM0RFVEIkMRERIkVURDI0UyNDAAIzMgMxIhM0er3dyWRCIhEiRVVFUzRDVVMBIzIjQxEQAUe8zN3MtRRVIiRVVSNVVSREQxNDMyIzABABRpqpmIq2EkRURTVVIUMjRCNDMzMyMzQwEQFYeHdmaKYiI0M1VVUiQRRDREQhEhEzI0IiIkd6qImHlSNUUyJFVTQxIzQyMjEREkMkVUIkRXmYZ2Z1NVMkQyVVVFNCFEIQIjIjVTRVQhNGeZh4mXVlQgNVVVUyNUREUxE0RVVDI1RTI0RpmYipZVMiEkVVVUNUUyVUM1QzVDEkQ1UjVUiZiKl2VUMkVUVVNFVEIjREMzNVQjQjRTRmWaqXmHhmVFZVRVVFZDQxAjMyNFVTRDVEeKtpmZd2ruyZhVVVVVVWREE0MlNVVFVUZovv/4apmHWu7//+p1RlZWVVQjQzRlQzRVa+/+7vlmiYd77e7u7/tVVVQ0VEMCRFVDRFWP7u7u7cqYZ77t7u7t7nRVQzI0MhIjVTMzRr/u7u7v7Jmazt3u7u7vlFVUIjQxAARVMzNX7u7u7u/6mqq+7u7u7u/VRVVEREEABFUzQ1j+7u7/3dzLic7e7u7u7vdERVQkQQAFVUREWP7u78qru3i7zu7u7u7u+lREVCRCERRVRENZ7+7+qZmavLqt7u7u7u79ZFVVREMjNVQzM1rv7uypmc7bms7t7u7u7u+lRDRVUyMzMhEzMhEAATRFQzRDIQABNCNFVVMiIQEyEjIzMjMhARIzI0NERVQxABNERFRVVUIRACMxABM0QgEjMzITM0QiNEIRIzI0VFVEVUMgAzNAATMxIzMSMhQ0IiIiIzMyEBJFVUJVREIBNEAAIzQzMQEzIzQkZ4hkUxAREiRVREMjRTI0MAAjMyAzEiEzM3vMzMyWMiESJFVUVTNENUUwETMiMzERABM1nMzMu7lFUiJFVVI1VVJERCE0MzIjMAEAEzWZmIdnqkRFRFNVUhQyRUI0MzMzIzNDARATR5iId2eaQjQzVVVSJBFENERCERESMjQiIiM0iZl3doc1RTIkVVNDEzNDIyMRESQyRFQiMzRomYZmZlUyRDNVVUU0IUQhAiIiNENFUyE0NWeJeYdmVCA1VVVTI1RERTETREVUMjVFMjREV5mKl2UyISRVVVQ1RTJVQzVDNEISRDVCNVRHmYqXVmQyRVRVVEVUQiNEQzM1VCNCNENFZmaZmYdoqGZlVFVUVkNDECMyI0VVNENURnm9x5mXd1ru7JiGVVVVZEQTQyU0VUVVRTWc7/7naJZ3W+3u/+uGVVZVVCNENFVDNFVTbf/u7thmiGSe3d3d7vlVVDRUQwJEVTMzRTOe7u7u7sqZiM7e7u3e7GVDMjQyEiNUMzNFVr7u7u7u2pmZzt7u7u7udEQiNDEABFUzM0RIzu7u7u7aeave7u7u7u6EVUREQQAEVDMzRTfe7+7u79maqs7u7u7u7rVFVCRBAAVVRERFJ977u77+7KmZzu7u7u7u1kRUJEIRFFQzQ0RHztmZm+7rirvO7e7u7u7oRVVEQyM0VDMzRVnMqZid/u27ur3u7u7u7upUNFVTIzMyETMyEQABNEVDNEMhAAEzI0VVUyIhATISMjMyQyEBEjMjQ0RFVDEAE0REVFVVQhEAIzEAEzRCASMzMhMzRCI0QhEjMjRUVURVQyADM0ABMzEjMxIyEzQiNEVVNDIQEkVVQlVEQgE0QAAjNDMxATMjNCWazMmFEBESJFVEQyNVMjQwACMzIDMSITMzSszMy7tjIRIkVVRVM0Q1RTARMyIzMREAEzR6qqmIq3VSIkVVUjVVUkREMTQzMiMwAQATM4mIdmWKhEVEU1VSFDI0QjQzMzMjM0MBEBM1eZmXd3ljNDNVVVIkEUQ0REIRERIyNCIiIzJYmZdmZ1RFMiRVU0MTM0MjIxERJDJEVCJDQ0aImHZmVTJEM1VVRTQhRCECIiI0QzVTITQ0VnmIh2ZUIDVVVVMkVERFMRNERVQyNUUyNERFaYqXdTMhJFVVVDVFMlVDNUM0QhJENUI1VEZ5ipdld1RVU1VURVRCI0RDIzVTI0I0Q0VniHmJh3Wsuqh1VVRWQ0MQIzIjRVU0Q1Q2ec7rd5d4db7v/cqYZVVkRBNDJTRVNVVFRIzv/ux1ZXdH7d3e7/yGVlVVI0Q0VUMzVVMo7+7u7Kh4dnzt3d3d3qZUNFRDAkNVMzNFMUnu7u7v/KmYrO3u7u7ux0MzRDISI1QzMkREXO7u7u7smImt7e7u7u7XVCJEMQADVDMzREV87u7u7uypqr3u7u7u7thVRERBAARUMzNEI3vu/u7u7sqprO3u7u7u6lVUNEIABVVEQ0Ukeu7e7u7tqZq97e7u7u7rZFQ0QhEUVDMzRERZy77u7u7bu7zu7u7u7ux1VURDIzRUMzJERGiprf7u7uuqq97u7u7u7ZU0ZVMjM=",
      },
      mobile: {
        width: 30,
        height: 25,
        packed:
          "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",
      },
    },
  };
  var wM = " .,:;-=+*ox%#@MW",
    ia = class {
      constructor(t = !1) {
        ((this.reduced = t),
          (this.active = !1),
          (this.playing = !1),
          (this.position = 0),
          (this.lastTime = 0),
          (this.frame = 0),
          (this.decoded = {}));
        let e = 0;
        ((this.ends = na.durations.map((n) => (e += n))),
          (this.duration = e),
          (this.frameCount = na.frameCount));
      }
      open(t) {
        ((this.active = !0),
          (this.playing = !this.reduced),
          (this.position = 0),
          (this.lastTime = t),
          (this.frame = 0));
      }
      close() {
        ((this.active = !1), (this.playing = !1));
      }
      tick(t) {
        return (
          this.active &&
            this.playing &&
            (this.position =
              (this.position + Math.max(0, Math.min(200, t - this.lastTime))) %
              this.duration),
          (this.lastTime = t),
          (this.frame = this.ends.findIndex((e) => this.position < e)),
          this.frame
        );
      }
      toggle(t) {
        return (this.tick(t), (this.playing = !this.playing), this.playing);
      }
      replay(t) {
        ((this.position = 0),
          (this.frame = 0),
          (this.lastTime = t),
          (this.playing = !0));
      }
      suspend(t) {
        this.lastTime = t;
      }
      draw(t, e, n, s, r = 1) {
        let a = t.cols < 50 ? "mobile" : "desktop",
          o = na.variants[a];
        (this.decoded[a] ||
          (this.decoded[a] = Uint8Array.from(atob(o.packed), (u) =>
            u.charCodeAt(0),
          )),
          this.tick(s));
        let l = this.decoded[a],
          c = this.frame * o.width * o.height;
        for (let u = 0; u < o.width * o.height; u++) {
          if (Math.floor(u / o.width) >= Math.ceil(o.height * r)) continue;
          let h = c + u,
            d = (l[h >> 1] >> (h % 2 ? 0 : 4)) & 15;
          d &&
            t.put(
              e + (u % o.width),
              n + Math.floor(u / o.width),
              wM[d],
              d > 11 ? 3 : d > 5 ? 1 : 2,
            );
        }
      }
    };
  function Uu(i, t, e) {
    if (!i.length) return null;
    let n = i.find((u) => u.id === t) || i[0],
      s = e === "ArrowLeft" || e === "ArrowRight",
      r = e === "ArrowLeft" || e === "ArrowUp" ? -1 : 1,
      a = n.x + n.w / 2,
      o = n.y + n.h / 2,
      l = i
        .filter((u) => u !== n)
        .map((u) => {
          let h = u.x + u.w / 2 - a,
            d = u.y + u.h / 2 - o,
            p = (s ? h : d) * r,
            g = Math.abs(s ? d : h),
            E = s ? Math.abs(d) < 0.8 : u.x <= a && u.x + u.w >= a;
          return {
            region: u,
            forward: p,
            side: g,
            score: p + g * (E ? 0.14 : 3.8) + (E ? 0 : 9),
          };
        }),
      c = l.filter((u) => u.forward > 0.25).sort((u, h) => u.score - h.score);
    return c.length
      ? c[0].region.id
      : (l.sort((u, h) => (u.side - h.side) * 6 + (u.forward - h.forward)),
        l[0]?.region.id || n.id);
  }
  function Tl(i, t, e = !1) {
    if (!i.length) return null;
    let n = i.findIndex((s) => s.id === t);
    return n < 0
      ? i[e ? i.length - 1 : 0].id
      : i[(n + i.length + (e ? -1 : 1)) % i.length].id;
  }
  var ze = document.getElementById("screen"),
    Pe = document.getElementById("terminal-input"),
    sa = document.getElementById("accessible-controls"),
    zu = document.getElementById("accessible-status"),
    Pu = document.getElementById("accessible-copy"),
    Ee = matchMedia("(prefers-reduced-motion: reduce)").matches,
    Me = new Xr(),
    Ul = new ta(),
    hn = new ea(),
    Re = new ia(Ee),
    Lu = "ardor-ideas-v1",
    Yn = [];
  try {
    let i = JSON.parse(localStorage.getItem(Lu) || "[]");
    Array.isArray(i) &&
      (Yn = [...new Set(i)].filter((t) => Kr.some((e) => e.id === t)));
  } catch {}
  var M = {
      mode: "cloud",
      mobile: innerWidth < 700,
      color: "orange",
      colorPreview: null,
      auto: !Ee,
      sound: !1,
      mosaic: !1,
      crt: !0,
      gain: 1,
      lens: 0.11,
      glow: 0.9,
      scanning: !1,
      scanProgress: 0,
      scanCount: 0,
      dialog: null,
      dialogStart: 0,
      dialogClosing: 0,
      selection: 0,
      message: null,
      category: "people",
      listPage: 0,
      detailPage: 0,
      detailPages: 1,
      detailStart: 0,
      hover: null,
      focus: null,
      hoverStart: 0,
      pageStart: 0,
      now: 0,
      ready: !1,
      commandFocused: !1,
      commandHistory: [],
      historyIndex: 0,
      lastLink: null,
      log: "START WITH ONE TASK. GROW INTO A WORKSPACE.",
      logAt: 0,
      phase: Ee ? "ready" : "intro",
      revealAt: 0,
      keyboard: !1,
      pendingFocus: null,
      modalOrigin: "cloud",
      colorReturn: null,
    },
    Zt = [],
    tt,
    Il = 0,
    Nl = "",
    Nu = "",
    ge = null,
    Wn = new Map(),
    ra = null;
  function Ou() {
    let i = innerWidth < 700;
    return i
      ? {
          mobile: i,
          cols: 40,
          rows: 56,
          worldRect: { x: 2, y: 14, w: 36, h: 17 },
        }
      : {
          mobile: i,
          cols: 84,
          rows: 46,
          worldRect: { x: 3, y: 14, w: 54, h: 18 },
        };
  }
  function he(i) {
    ((M.log = i.toUpperCase()),
      (M.logAt = performance.now()),
      (zu.textContent = i));
  }
  function Ts(i, t) {
    let e = [];
    for (let n of String(i).split(`
`)) {
      if (!n) {
        e.push("");
        continue;
      }
      let s = "";
      for (let r of n.split(" ")) {
        for (
          s.length + r.length + (s ? 1 : 0) > t && (s && e.push(s), (s = ""));
          r.length > t;
        )
          (e.push(r.slice(0, t)), (r = r.slice(t)));
        s += (s ? " " : "") + r;
      }
      s && e.push(s);
    }
    return e;
  }
  function UM(i, t, e, n, s, r) {
    i.text(t, e, (`${n} ${s}` + ".".repeat(r)).slice(0, r), 1);
  }
  function bn(i, t = M.pageStart) {
    if (Ee) return i;
    let e = Math.floor(i.length * Math.max(0, Math.min(1, (M.now - t) / 430))),
      n = " .:\u259101";
    return [...i]
      .map((s, r) =>
        r < e || s === " " ? s : n[(r * 7 + Math.floor(M.now / 65)) % n.length],
      )
      .join("");
  }
  function Xt(i, t, e, n, s, r, a, o = !1) {
    let l = { id: t, x: e, y: n, w: s, h: 1, label: r, callback: a };
    Zt.push(l);
    let c = M.hover === t || M.focus === t,
      u = o || Ee ? 1 : Math.min(1, (M.now - M.hoverStart) / 150),
      h = o || c ? Math.ceil(s * u) : 0,
      d = ((M.keyboard && M.focus === t ? ">" : " ") + r)
        .padEnd(s, " ")
        .slice(0, s);
    for (let p = 0; p < s; p++) {
      let g = p < h;
      i.put(e + p, n, d[p], g ? 5 : 1, g ? (c ? 1 : 4) : 0);
    }
    return l;
  }
  function on(i, t, e, n, s, r, a) {
    let o = { id: t, x: e, y: n, w: s, h: 1, label: r, callback: a };
    Zt.push(o);
    let l = M.focus === t;
    return (
      l && i.fill(e, n, s, 1, " ", 5, 4),
      i.text(e, n, r, l ? 5 : M.hover === t ? 3 : 2, l ? 4 : 0, s),
      o
    );
  }
  function NM(i, t, e) {
    let n = M.hover === "close" || M.focus === "close";
    (i.fill(t, e, 3, 1, " ", n ? 5 : 1, n ? 4 : 0),
      i.put(t + 1, e, "X", n ? 5 : 3, n ? 4 : 0),
      Zt.push({
        id: "close",
        x: t,
        y: e,
        w: 3,
        h: 1,
        label: "Close window. Escape.",
        callback: ku,
      }));
  }
  function Is(i) {
    ((M.lastLink = Ss[i]),
      window.open(Ss[i], "_blank", "noopener,noreferrer"),
      he(
        `${i === "start" ? "The Ardor workspace" : i === "home" ? "Ardor.cloud" : i} opens in a new tab.`,
      ));
  }
  function As(i, t, e, n, s, r, a, o = !1) {
    let l = o
      ? on(i, t, e, n, s, r, () => Is(a))
      : Xt(i, t, e, n, s, r, () => Is(a), !0);
    l.href = Ss[a];
  }
  function bl(i, t, e, n, s, r, a, o) {
    let l = s - 2,
      c = Math.max(0, Math.min(l - 1, Math.round(r * (l - 1)))),
      u = M.focus === t;
    (i.text(e, n, "[" + "\u2500".repeat(l) + "]", u ? 5 : 2, u ? 4 : 0),
      i.put(e + c + 1, n, "\u2588", u ? 5 : 3, u ? 4 : 0),
      Zt.push({
        id: t,
        x: e,
        y: n,
        w: s,
        h: 1,
        label: o,
        range: !0,
        value: r,
        onChange: a,
        callback: () => a(Math.min(1, r + 0.1)),
      }));
  }
  function CM(i, t, e) {
    (Ul.draw(i, t, e, (M.now - (tt?.started || 0)) * 0.001, Ee),
      Zt.push({
        id: "brand",
        x: t,
        y: e,
        w: 10,
        h: 7,
        label: "Animated Ardor pixel mark. Open product overview.",
        callback: () => oe("overview"),
      }));
  }
  function DM(i) {
    let t = M.mobile,
      e = i.cols,
      n = Ae[M.mode];
    (i.text(
      3,
      2,
      (Ee || Math.floor(M.now / 1e3) % 2 ? "\u2197" : "\u2192") +
        "ARDOR / IN COMMUNICATION",
      1,
    ),
      t || As(i, "source", e - 18, 2, 14, "ARDOR.CLOUD \u2197", "home", !0),
      CM(i, 3, 4));
    let s = t ? 14 : 17,
      r = e - s - 4;
    (i.fill(s, 4, r, 5, " ", 5, 4),
      (t
        ? [
            "A R D O R",
            "ONE AGENT. ANY TASK.",
            "FREE: GPT-6 ASTRA",
            "+ TOP GPT MODELS",
            "GENEROUS TOKENS",
          ]
        : [
            "A R D O R / PRODUCT TERMINAL",
            "ONE AGENT. EVERY APP. ANY TASK.",
            "FREE PLAN: GPT-6 ASTRA AND TOP GPT MODELS. $0 TO START.",
            "GENEROUS TOKEN LIMITS. 10\xD7 USAGE IN THE LIMITED-TIME PROMO.",
            "ARROWS TO EXPLORE. ENTER TO OPEN.",
          ]
      ).forEach((o, l) => i.text(s + 1, 4 + l, o, l === 0 ? 3 : 5, 4, r - 2)),
      t || i.text(e - 5 - n.name.length, 4, bn(n.name), 3, 4, n.name.length),
      UM(i, 3, 11, "USP:", bn(n.name), e - 7),
      t
        ? i.text(3, 12, bn(n.shortField), 2, 0, 34)
        : (i.text(3, 12, bn(n.field), 2, 0, 54),
          i.text(60, 12, "CLOUD / TEAM / APPS", 2)));
  }
  function dn(i) {
    if (!(!Ae[i] || M.mode === i)) {
      ((M.mode = i),
        (M.category = Ae[i].category),
        (M.pageStart = performance.now()),
        tt.world.setMode(i),
        (tt.worldVisibility = M.dialog ? 0 : 1));
      try {
        history.replaceState(null, "", `#${Ae[i].slug}`);
      } catch {}
      (he(`${Ae[i].name}. ${Ae[i].field}`), Me.tick());
    }
  }
  function FM() {
    ((M.auto = !M.auto),
      (tt.world.auto = M.auto),
      he(
        M.auto
          ? "Continuous Y rotation on."
          : "Y rotation paused. Drag the 3D field to explore.",
      ),
      Me.tick());
  }
  function zl(i) {
    let t = In.find((e) => e.id === i);
    t &&
      ((M.color = i),
      (M.colorPreview = null),
      tt.setColor(t, !0),
      he(`${t.label} phosphor selected.`),
      Me.tick());
  }
  function Pl(i) {
    if (M.dialog !== "colors" || M.dialogClosing || !i?.startsWith("color-"))
      return;
    let t = In.find((e) => `color-${e.id}` === i);
    !t ||
      M.colorPreview === t.id ||
      ((M.colorPreview = t.id),
      tt.setColor(t, !0),
      (zu.textContent = `${t.label} live preview. Enter keeps it; Escape restores ${M.color}.`));
  }
  function bs() {
    return M.colorPreview || M.color;
  }
  function Ki() {
    ((M.colorPreview = null), (M.colorReturn = M.dialog), oe("colors"));
  }
  function Ll() {
    let i = M.colorReturn,
      t = M.modalOrigin;
    ((M.colorReturn = null),
      (M.colorPreview = null),
      tt.setColor(
        In.find((e) => e.id === M.color),
        !0,
      ),
      gi(() => {
        i &&
          (oe(i),
          (M.modalOrigin = t),
          i === "config" && (M.pendingFocus = "config-color"));
      }));
  }
  function Bu(i) {
    (zl(i), Ll());
  }
  function aa() {
    oe("usp", Ae[M.mode].story);
  }
  function un(i) {
    Zt.find((e) => e.id === i) &&
      ((M.focus = i),
      (M.pendingFocus = null),
      (M.hover = null),
      (M.hoverStart = performance.now()),
      Pl(i),
      i.startsWith("case-") &&
        (M.dialog === "list" || M.dialog === "saved") &&
        (M.selection = Math.max(
          0,
          ca().findIndex((e) => "case-" + e.id === i),
        )),
      sa.querySelector(`[data-action="${i}"]`)?.focus({ preventScroll: !0 }));
  }
  function Cl() {
    M.phase === "intro"
      ? hn.skip(performance.now())
      : M.phase === "reveal" && (M.revealAt = performance.now() - 1100);
  }
  function oa() {
    (Re.close(),
      (M.dialog = null),
      (M.dialogClosing = 0),
      (ra = null),
      Pe.blur(),
      (M.commandFocused = !1),
      (M.phase = Ee ? "ready" : "intro"),
      (M.ready = Ee),
      (M.revealAt = 0),
      (M.focus = null),
      (M.pendingFocus = null),
      hn.reset(),
      (tt.worldVisibility = 0),
      (tt.visibility = 0),
      (tt.started = performance.now()),
      (document.body.dataset.ready = String(Ee)),
      ze.focus({ preventScroll: !0 }),
      he(
        Ee
          ? "Introduction is skipped because reduced motion is enabled."
          : "Signal genesis. Enter or Escape skips the introduction.",
      ));
  }
  function Ol() {
    ((M.mosaic = !M.mosaic),
      (tt.targetMosaic = M.mosaic ? 1 : 0),
      he(`Raster: ${M.mosaic ? "character blocks" : "ASCII characters"}.`),
      Me.tick());
  }
  function zM(i) {
    let t = Ae[M.mode];
    if (M.mobile)
      (i.text(3, 13, `[ ${t.number} / ${t.mobileProjection} ]`, 2, 0, 34),
        t.mobile.forEach((e, n) =>
          i.text(3, 31 + n, bn(e), n === 0 ? 1 : 2, 0, 34),
        ),
        Xt(
          i,
          "cloud",
          3,
          34,
          16,
          "1 ALWAYS ON",
          () => dn("cloud"),
          M.mode === "cloud",
        ),
        Xt(
          i,
          "team",
          22,
          34,
          15,
          "2 TOGETHER",
          () => dn("team"),
          M.mode === "team",
        ),
        Xt(
          i,
          "apps",
          3,
          36,
          16,
          "3 REAL APPS",
          () => dn("apps"),
          M.mode === "apps",
        ),
        Xt(i, "free", 22, 36, 15, "4 FREE ACCESS", () => oe("free", ardorFree)),
        Xt(i, "config", 3, 38, 16, "5 DISPLAY", () => oe("config")),
        on(i, "story", 22, 38, 15, "STORY [U] \u21B5", aa),
        on(i, "color", 3, 39, 18, `COLOR: ${bs().toUpperCase()} [C]`, Ki),
        on(i, "secret-signal", 22, 39, 15, "SECRET [K] \u21B5", () =>
          oe("rickroll"),
        ));
    else {
      (i.text(3, 13, `[ ${t.number} / ${t.projection} ]`, 2),
        i.text(60, 14, "WHY ARDOR / 3 USPs", 1),
        i.rule(60, 15, 20, 2, "."));
      for (let [e, n] of ["cloud", "team", "apps"].entries())
        Xt(i, n, 60, 17 + e * 2, 20, Ae[n].menu, () => dn(n), M.mode === n);
      (Xt(i, "free", 60, 23, 20, "4 FREE ACCESS", () => oe("free", ardorFree)),
        Xt(i, "config", 60, 25, 20, "5 DISPLAY CONFIG.", () => oe("config")),
        i.text(60, 27, "KEYBOARD READY", 2),
        i.text(60, 28, "\u2191\u2193\u2190\u2192 SELECT / \u21B5 OPEN", 2),
        on(i, "story", 60, 30, 20, "READ THIS USP [U] \u21B5", aa),
        on(i, "help", 60, 31, 20, "ALL SHORTCUTS [?] \u21B5", () => oe("help")),
        on(i, "color", 60, 33, 20, `COLOR: ${bs().toUpperCase()} [C]`, Ki),
        on(i, "secret-signal", 60, 35, 20, "SECRET SIGNAL [K] \u21B5", () =>
          oe("rickroll"),
        ),
        t.lines.forEach((e, n) =>
          i.text(3, 33 + n, bn(e), n === 0 ? 1 : 2, 0, 54),
        ));
    }
    if (M.scanning) {
      let e = tt.rect,
        n = M.scanProgress,
        s = Math.round((e.w - 10) * n);
      (i.fill(e.x, e.y + e.h - 3, e.w, 3, " ", 1, 0),
        i.text(e.x + 1, e.y + e.h - 3, "VISUAL FIELD SWEEP", 3),
        i.text(
          e.x + 1,
          e.y + e.h - 1,
          "[" +
            "\u2588".repeat(s) +
            "\u2591".repeat(e.w - 10 - s) +
            "] " +
            String(Math.floor(n * 100)).padStart(2, "0") +
            "%",
          1,
        ));
    }
  }
  function Dl() {
    (Pe.focus({ preventScroll: !0 }),
      (M.commandFocused = !0),
      (M.focus = "command"),
      (M.hoverStart = performance.now()));
  }
  function PM(i) {
    let t = M.mobile,
      e = i.cols,
      n = t ? 40 : 36,
      s = t ? 42 : 37,
      r = t ? 22 : e - 19,
      a = 15,
      o = t
        ? ["make something", "meet your agent", "start for free"]
        : [
            "what can you make with Ardor?",
            "one agent, from idea to a running app",
            "describe it once. give your idea a home",
          ];
    (i.rule(3, n, e - 7, 2),
      [
        ["examples", "EXAMPLES [E]", () => oe("list")],
        ["overview", "OVERVIEW [A]", () => oe("overview")],
        ["start", "START FREE [G]", "start"],
      ].forEach(([S, x, V], C) => {
        let I = o[C].slice(0, r - 5);
        (i.text(3, s + C, I, 2),
          i.text(
            4 + I.length,
            s + C,
            ".".repeat(Math.max(0, r - I.length - 5)),
            7,
          ),
          typeof V == "string"
            ? As(i, S, r, s + C, a, x, V)
            : Xt(i, S, r, s + C, a, x, V, !0));
      }));
    let c = t ? 47 : 42,
      u = t ? 5 : 11,
      h = t ? 22 : e - u - 19;
    i.text(3, c, t ? "> " : "YOU > ", 1);
    let d = Pe.value.toUpperCase(),
      p = Math.max(0, d.length - h + 1);
    (i.text(
      u,
      c,
      (d.slice(p) + "\xB7".repeat(h)).slice(0, h),
      M.commandFocused ? 3 : 2,
    ),
      Zt.push({
        id: "command",
        x: u,
        y: c,
        w: h,
        h: 1,
        label: "Enter an explorer command. Type HELP for commands.",
        callback: Dl,
      }),
      (Ee || Math.floor(M.now / 650) % 2 === 0) &&
        i.put(
          u + Math.min(d.length, h - 1),
          c,
          "\u2588",
          M.commandFocused ? 3 : 2,
        ),
      Xt(
        i,
        "send",
        t ? 29 : e - 17,
        c,
        t ? 8 : 13,
        "SEND \u21B5",
        () => {
          Pe.value.trim() ? Wu(Pe.value) : Dl();
        },
        !0,
      ));
    let g = Ts(M.log, t ? 32 : e - 11),
      E = t ? 49 : 44,
      m = Ee ? 1 / 0 : Math.floor((M.now - M.logAt) / 12),
      f = 0;
    for (let S = 0; S < Math.min(t ? 2 : 1, g.length); S++)
      (i.text(
        3,
        E + S,
        (S === 0 ? "\u21B3 " : "  ") + g[S].slice(0, Math.max(0, m - f)),
        2,
        0,
        e - 6,
      ),
        (f += g[S].length));
    t &&
      i.text(3, 53, `ARDOR.CLOUD / ${M.sound ? "AUDIO ON" : "? FOR HELP"}`, 2);
  }
  function ca() {
    return M.dialog === "saved"
      ? Yn.map((i) => Kr.find((t) => t.id === i))
      : Kr.filter((i) => i.category === M.category);
  }
  function oe(i, t = null) {
    (M.dialog || (M.modalOrigin = M.focus || M.mode),
      M.dialog === "rickroll" && Re.close(),
      (M.dialog = i),
      (M.message = t),
      (M.dialogStart = performance.now()),
      (M.detailStart = M.dialogStart),
      (M.dialogClosing = 0),
      (M.selection = 0),
      (M.listPage = 0),
      (M.detailPage = 0),
      (M.detailPages = 1),
      (tt.worldVisibility = 0),
      Pe.blur(),
      ze.focus({ preventScroll: !0 }),
      (M.commandFocused = !1),
      (M.focus = null),
      Me.tick(),
      (M.pendingFocus =
        i === "rickroll"
          ? "rick-play"
          : i === "config"
            ? "gain"
            : i === "help"
              ? "guide-return"
              : i === "colors"
                ? `color-${M.color}`
                : i === "list" || i === "saved"
                  ? "@list"
                  : "@detail"),
      i === "rickroll" &&
        (Re.open(M.dialogStart),
        he(
          "Secret signal acquired. You have been rickrolled. P pauses, 0 replays, Escape returns.",
        )));
  }
  function gi(i) {
    M.dialog &&
      (M.dialog === "rickroll" && Re.close(),
      Ee
        ? ((M.dialog = null),
          (M.dialogClosing = 0),
          (tt.worldVisibility = 1),
          (M.pendingFocus = M.modalOrigin),
          i?.())
        : ((M.dialogClosing = performance.now()), (ra = i || null)),
      ze.focus({ preventScroll: !0 }),
      Me.tick());
  }
  function ku() {
    M.dialog === "colors" ? Ll() : gi();
  }
  function LM(i) {
    i && (oe("message", i), he(`Explore: ${i.title}.`));
  }
  function OM(i) {
    if (Yn.includes(i.id)) {
      he("This idea is already saved. Type SAVED to find it.");
      return;
    }
    Yn.push(i.id);
    let t = !0;
    try {
      localStorage.setItem(Lu, JSON.stringify(Yn));
    } catch {
      t = !1;
    }
    (he(
      t
        ? "Idea saved on this device. Type SAVED to return to it."
        : "Idea saved for this session.",
    ),
      Me.tick());
  }
  function Qu(i) {
    return (
      i.body +
      (i.prompt
        ? `

TRY ASKING ARDOR
> ` + i.prompt
        : "")
    );
  }
  function Fl(i) {
    ((M.detailPage = Math.max(
      0,
      Math.min(M.detailPages - 1, M.detailPage + i),
    )),
      (M.detailStart = performance.now()),
      (M.pendingFocus = "@detail"),
      Me.tick());
  }
  function BM(i, t, e, n, s, r, a) {
    let o = t + 3,
      l = n - 6,
      c = e + 5;
    (Ts(r.title, l).forEach((f) => i.text(o, c++, f, 3)),
      c++,
      i.text(o, c++, r.tag, 2, 0, l),
      c++);
    let u = Ts(Qu(r), l),
      h = Math.max(1, e + s - 9 - c);
    ((M.detailPages = Math.max(1, Math.ceil(u.length / h))),
      (M.detailPage = Math.min(M.detailPage, M.detailPages - 1)));
    let d = u.slice(M.detailPage * h, (M.detailPage + 1) * h),
      p = Ee
        ? 1 / 0
        : Math.max(0, Math.floor((M.now - M.detailStart - 180) / 7)),
      g = 0;
    for (let f of d)
      (i.text(o, c++, f.slice(0, Math.max(0, p - g)), 1), (g += f.length));
    let E = e + s - 8;
    (M.detailPages > 1 &&
      (M.detailPage > 0 &&
        Xt(i, "detail-prev", o, E, 9, "< PREV", () => Fl(-1)),
      i.text(
        t + Math.floor(n / 2) - 2,
        E,
        `${M.detailPage + 1}/${M.detailPages}`,
        2,
      ),
      M.detailPage < M.detailPages - 1 &&
        Xt(i, "detail-next", t + n - 12, E, 9, "NEXT >", () => Fl(1))),
      As(
        i,
        "detail-source",
        o,
        e + s - 6,
        l,
        "SOURCE: ARDOR.CLOUD \u2197",
        "home",
        !0,
      ));
    let m = Math.floor((l - 2) / 2);
    (a
      ? As(i, "detail-pricing", o, e + s - 4, m, "PRICING \u2197", "pricing")
      : Xt(
          i,
          "preserve",
          o,
          e + s - 4,
          m,
          Yn.includes(r.id) ? "IDEA SAVED \u2713" : "SAVE IDEA +",
          () => OM(r),
          !0,
        ),
      As(
        i,
        "detail-start",
        o + m + 2,
        e + s - 4,
        l - m - 2,
        "START FREE \u2197",
        "start",
      ),
      Xt(
        i,
        "detail-return",
        o,
        e + s - 2,
        l,
        a ? "RETURN TO TERMINAL \u21B5" : "RETURN TO EXAMPLES \u21B5",
        () => (a ? gi() : oe("list")),
      ));
  }
  function kM(i) {
    ((M.category = i),
      (M.selection = 0),
      (M.listPage = 0),
      (M.detailStart = performance.now()),
      (M.pendingFocus = "@list"),
      Me.tick());
  }
  function QM(i, t, e, n, s, r) {
    let a = t + 3,
      o = n - 6;
    if (r) i.text(a, e + 5, "IDEAS KEPT ON THIS DEVICE.", 3, 0, o);
    else {
      let u = Math.floor((o - 2) / 3);
      Al.forEach((h, d) =>
        Xt(
          i,
          `category-${h.id}`,
          a + d * (u + 1),
          e + 5,
          u,
          h.label,
          () => kM(h.id),
          M.category === h.id,
        ),
      );
    }
    let l = ca(),
      c = Math.max(1, Math.ceil(l.length / 4));
    ((M.listPage = Math.min(M.listPage, c - 1)),
      i.text(
        a,
        e + 7,
        r
          ? `${l.length} SAVED / READY WHEN YOU ARE`
          : Al.find((u) => u.id === M.category).description,
        2,
        0,
        o,
      ),
      l.length ||
        Ts(
          "Your next idea belongs here. Open an example and choose SAVE IDEA to keep it on this device.",
          o,
        ).forEach((u, h) => i.text(a, e + 11 + h, u, 1)),
      l.slice(M.listPage * 4, M.listPage * 4 + 4).forEach((u, h) => {
        let d = M.listPage * 4 + h,
          p = e + 10 + h * 4;
        (i.text(
          a,
          p - 1,
          `${String(d + 1).padStart(2, "0")} / ${u.tag}`,
          2,
          0,
          o,
        ),
          (Xt(
            i,
            `case-${u.id}`,
            a,
            p,
            o,
            bn(u.title, M.detailStart),
            () => LM(u),
            M.selection === d,
          ).label = u.title),
          i.text(a + 1, p + 1, bn(u.teaser, M.detailStart), 2, 0, o - 1));
      }),
      c > 1 &&
        (M.listPage > 0 &&
          Xt(i, "list-prev", a, e + s - 6, 10, "< PREV", () => {
            (M.listPage--,
              (M.selection = M.listPage * 4),
              (M.detailStart = performance.now()));
          }),
        i.text(
          t + Math.floor(n / 2) - 2,
          e + s - 6,
          `${M.listPage + 1}/${c}`,
          2,
        ),
        M.listPage < c - 1 &&
          Xt(i, "list-next", t + n - 13, e + s - 6, 10, "NEXT >", () => {
            (M.listPage++,
              (M.selection = M.listPage * 4),
              (M.detailStart = performance.now()));
          })),
      Xt(
        i,
        "saved-list",
        a,
        e + s - 4,
        o,
        r
          ? "EXPLORE ALL EXAMPLES \u21B5"
          : `SAVED IDEAS [${String(Yn.length).padStart(2, "0")}] \u21B5`,
        () => oe(r ? "list" : "saved"),
      ),
      Xt(i, "list-return", a, e + s - 2, o, "RETURN TO TERMINAL \u21B5", () =>
        gi(),
      ));
  }
  function HM(i, t, e, n, s) {
    let r = t + 3,
      a = n - 6,
      o = [
        ["ARROWS / TAB", "SELECT A CONTROL"],
        ["ENTER / SPACE", "OPEN / APPLY"],
        ["1 - 5", "3 USPs / FREE ACCESS / DISPLAY"],
        ["U / E / A", "STORY / EXAMPLES / OVERVIEW"],
        ["C / T / M", "COLOR / RASTER / AUDIO"],
        ["G", "START FREE (NEW TAB)"],
        ["SHIFT + ARROWS", "ROTATE THE 3D IMAGE"],
        ["+ - / R", "ZOOM / RESET THE VIEW"],
        ["B / /", "REPLAY INTRO / COMMAND LINE"],
        ["ESC / ? / K", "CLOSE / HELP / SECRET SIGNAL"],
      ],
      l = e + 5;
    for (let [c, u] of o)
      M.mobile
        ? (i.text(r, l++, c, 3), i.text(r, l++, u, 2, 0, a), l++)
        : (i.text(r, l, c, 3), i.text(r + 20, l, u, 2, 0, a - 20), (l += 2));
    (Ts("Product explorer only. Real work starts in Ardor.", a).forEach(
      (c, u) => i.text(r, e + s - 5 + u, c, 2),
    ),
      Xt(i, "guide-return", r, e + s - 2, a, "RETURN TO TERMINAL \u21B5", () =>
        gi(),
      ));
  }
  function GM(i, t, e, n, s) {
    let r = t + 3,
      a = n - 6;
    (on(i, "config-replay", r, e + 5, a, "REPLAY THE INTRO [B] \u21B5", oa),
      i.text(
        r,
        e + 7,
        `PHOSPHOR GAIN ...... ${Math.round(M.gain * 100)}%`,
        1,
        0,
        a,
      ),
      bl(
        i,
        "gain",
        r,
        e + 8,
        a,
        (M.gain - 0.6) / 1.2,
        (o) => {
          ((M.gain = 0.6 + o * 1.2), (tt.gain = M.gain));
        },
        "Phosphor brightness",
      ),
      i.text(
        r,
        e + 10,
        `LENS CURVATURE ..... ${Math.round(M.lens * 1e3)}`,
        1,
        0,
        a,
      ),
      bl(
        i,
        "lens",
        r,
        e + 11,
        a,
        M.lens / 0.18,
        (o) => {
          ((M.lens = o * 0.18), (tt.curvature = M.lens));
        },
        "Glass lens curvature",
      ),
      Xt(
        i,
        "config-color",
        r,
        e + 13,
        a,
        `PHOSPHOR COLOR: ${M.color.toUpperCase()} \u21B5`,
        Ki,
      ),
      i.text(
        r,
        e + 15,
        `GLYPH GLOW ........ ${Math.round(M.glow * 100)}%`,
        1,
        0,
        a,
      ),
      bl(
        i,
        "glow",
        r,
        e + 16,
        a,
        M.glow / 1.4,
        (o) => {
          ((M.glow = o * 1.4), (tt.glow = M.glow));
        },
        "Character glow, not a screen border",
      ),
      Xt(
        i,
        "config-raster",
        r,
        e + 18,
        a,
        `RASTER: ${M.mosaic ? "CHARACTER BLOCKS" : "ASCII CHARACTERS"} \u21B5`,
        Ol,
      ),
      Xt(
        i,
        "config-orbit",
        r,
        e + 20,
        a,
        `Y ROTATION: ${M.auto ? "ON" : "OFF"} \u21B5`,
        FM,
      ),
      Xt(
        i,
        "config-crt",
        r,
        e + 22,
        a,
        `SCANLINES: ${M.crt ? "ON" : "OFF"} \u21B5`,
        () => {
          ((M.crt = !M.crt), (tt.crt = M.crt ? 1 : 0));
        },
      ),
      Xt(
        i,
        "config-sound",
        r,
        e + 24,
        a,
        `AMBIENT AUDIO: ${M.sound ? "ON" : "OFF"} \u21B5`,
        la,
      ),
      Xt(
        i,
        "config-reset",
        r,
        e + s - 5,
        a,
        "RESTORE DISPLAY DEFAULTS \u21BA",
        JM,
      ),
      Xt(i, "config-return", r, e + s - 3, a, "RETURN TO TERMINAL \u21B5", () =>
        gi(),
      ));
  }
  function ZM(i, t, e, n, s) {
    let r = t + 3,
      a = n - 6;
    (i.text(r, e + 5, "LIVE COLOR. EVERY CHARACTER.", 2, 0, a),
      In.forEach((o, l) => {
        let c = bs() === o.id;
        Xt(
          i,
          `color-${o.id}`,
          r,
          e + 8 + l * 2,
          a,
          `${l + 1} ${o.label}${c ? (o.id === M.color ? " / SELECTED" : " / PREVIEW") : ""}`,
          () => Bu(o.id),
          c,
        );
      }),
      i.text(r, e + s - 6, "HOVER / ARROWS = LIVE PREVIEW", 2, 0, a),
      i.text(r, e + s - 5, "ENTER KEEP / ESC CANCEL", 2, 0, a),
      Xt(
        i,
        "colors-return",
        r,
        e + s - 3,
        a,
        "KEEP ORIGINAL COLOR \u21B5",
        Ll,
      ));
  }
  function Hu() {
    let i = Re.toggle(performance.now());
    (he(
      i
        ? "ASCII Rickroll playing. P pauses."
        : "ASCII Rickroll paused. P resumes.",
    ),
      Me.tick());
  }
  function Gu() {
    (Re.replay(performance.now()),
      he("Replaying the secret signal."),
      Me.tick());
  }
  function WM(i, t, e, n, s) {
    let r = t + 3,
      a = n - 6;
    (i.text(r, e + 5, bn("NEVER GONNA GIVE YOU UP", M.dialogStart), 3, 0, a),
      i.text(
        r,
        e + 6,
        M.mobile ? "RICK ASTLEY / ASCII" : "RICK ASTLEY / ASCII TRANSMISSION",
        2,
        0,
        a,
      ));
    let o = Ee
      ? 1
      : Math.max(0, Math.min(1, (M.now - M.dialogStart - 230) / 420));
    Re.draw(i, r, e + 8, M.now, o);
    let l = Re.playing ? "PLAYING" : "PAUSED";
    i.text(r, e + s - 6, `${l} / SILENT LOOP / 20 FPS`, 2, 0, a);
    let c = Math.floor(((a - 2) * Re.position) / Re.duration);
    i.text(r, e + s - 5, "[" + "=".repeat(c) + ".".repeat(a - 2 - c) + "]", 2);
    let u = Math.floor((a - 2) / 2);
    (Xt(
      i,
      "rick-play",
      r,
      e + s - 3,
      u,
      `${Re.playing ? "PAUSE" : "PLAY"} [P]`,
      Hu,
    ),
      Xt(i, "rick-replay", r + u + 2, e + s - 3, a - u - 2, "REPLAY [0]", Gu),
      on(i, "rick-return", r, e + s - 2, a, "RETURN TO TERMINAL [ESC]", () =>
        gi(),
      ));
  }
  function YM(i) {
    if (!M.dialog) return;
    Zt = [];
    let t = M.mobile,
      e = M.dialog === "colors",
      n = M.dialog === "rickroll",
      s = t ? 36 : e ? 40 : 58,
      r = n ? 40 : e ? 17 + In.length * 2 : t ? 39 : 30,
      a = Math.floor((i.cols - s) / 2),
      o = n
        ? Math.floor((i.rows - r) / 2)
        : e
          ? Math.max(9, Math.floor((i.rows - r) / 2))
          : t
            ? 9
            : 10;
    for (let h = 10; h < i.rows - 1; h++)
      for (let d = 2; d < i.cols - 2; d++) {
        let p = h * i.cols + d;
        i.current[p] = (i.current[p] & 1023) | 7168;
      }
    let l = Ee ? 1 : Math.min(1, (M.now - M.dialogStart) / 230),
      c = Math.max(1, Math.floor(r * l));
    if (
      (M.dialogClosing &&
        (c = Math.max(
          1,
          Math.floor(r * (1 - Math.min(1, (M.now - M.dialogClosing) / 180))),
        )),
      i.box(a, o + Math.floor((r - c) / 2), s, c, 1, 0),
      l < 1 || M.dialogClosing)
    )
      return;
    let u = {
      config: "DISPLAY CONFIGURATION",
      help: "TERMINAL FIELD GUIDE",
      list: "WHAT CAN YOU MAKE?",
      saved: "YOUR SAVED IDEAS",
      overview: "MEET YOUR CLOUD AGENT",
      message: "IDEAS INTO REALITY",
      usp: "WHY ARDOR / THE FULL STORY",
      free: "FREE ACCESS / THE DETAILS",
      colors: "CHOOSE YOUR PHOSPHOR",
      rickroll: "SECRET SIGNAL / 1987",
    };
    (i.text(a + 2, o + 1, u[M.dialog], 2, 0, s - 7),
      NM(i, a + s - 5, o + 1),
      i.rule(a + 1, o + 3, s - 2, 7),
      ["message", "overview", "usp", "free"].includes(M.dialog)
        ? BM(
            i,
            a,
            o,
            s,
            r,
            M.dialog === "overview" ? $r : M.message,
            M.dialog !== "message",
          )
        : M.dialog === "list" || M.dialog === "saved"
          ? QM(i, a, o, s, r, M.dialog === "saved")
          : M.dialog === "help"
            ? HM(i, a, o, s, r)
            : M.dialog === "config"
              ? GM(i, a, o, s, r)
              : M.dialog === "colors"
                ? ZM(i, a, o, s, r)
                : M.dialog === "rickroll" && WM(i, a, o, s, r));
  }
  function JM() {
    ((M.gain = 1),
      (M.lens = 0.11),
      (M.glow = 0.9),
      (M.crt = !0),
      (M.mosaic = !1),
      (M.auto = !Ee),
      (tt.gain = 1),
      (tt.curvature = 0.11),
      (tt.crt = 1),
      (tt.targetMosaic = 0),
      (tt.world.auto = M.auto),
      (tt.glow = 0.9),
      zl("orange"),
      tt.world.reset(),
      he("Orange phosphor and original display settings restored."),
      Me.tick());
  }
  function Zu() {
    M.scanning ||
      ((M.scanning = !0),
      (M.scanProgress = 0),
      tt.world.startScan(),
      he("Sweeping the visual field. Explore ideas with CASES."),
      Me.tick("scan"));
  }
  function qM(i) {
    ((M.scanProgress = i), (tt.compositeUniforms.uScan.value = i));
  }
  function jM() {
    ((M.scanning = !1),
      M.scanCount++,
      (tt.compositeUniforms.uScan.value = -1),
      he("Field sweep complete. One agent. Every app. Any task."),
      Me.tick("scan"));
  }
  async function la() {
    try {
      ((M.sound = await Me.toggle()),
        he(M.sound ? "Ambient audio on." : "Ambient audio off."));
    } catch {
      he("Audio is unavailable in this browser.");
    }
  }
  function Wu(i) {
    let t = i.trim();
    if (!t) return;
    (M.commandHistory.push(t), (M.historyIndex = M.commandHistory.length));
    let [e, n] = t.toUpperCase().split(/\s+/);
    ((Pe.value = ""),
      ["CLOUD", "ANYWHERE", "1", "01"].includes(e)
        ? dn("cloud")
        : ["TEAM", "TOGETHER", "CONNECT", "2", "02"].includes(e)
          ? dn("team")
          : ["APPS", "BUILD", "RUN", "DEPLOY", "3", "03"].includes(e)
            ? dn("apps")
            : ["CASES", "EXAMPLES", "READ"].includes(e)
              ? oe("list")
              : e === "SAVED"
                ? oe("saved")
                : ["ABOUT", "ARDOR", "OVERVIEW"].includes(e)
                  ? oe("overview")
                  : e === "HELP" || e === "?"
                    ? oe("help")
                    : ["FREE", "ASTRA", "GPT", "MODELS", "4", "04"].includes(e)
                      ? oe("free", ardorFree)
                      : ["CONFIG", "DISPLAY", "5", "05"].includes(e)
                        ? oe("config")
                        : e === "SOUND" || e === "MUTE"
                          ? la()
                          : e === "COLOR"
                            ? n && In.some((s) => s.id === n.toLowerCase())
                              ? zl(n.toLowerCase())
                              : n
                                ? he(
                                    `Colors: ${In.map((c) => c.label).join(", ")}.`,
                                  )
                                : Ki()
                            : e === "STORY" || e === "USP"
                              ? aa()
                              : e === "INTRO" || e === "BOOT"
                                ? oa()
                                : e === "RICKROLL" || e === "SECRET"
                                  ? oe("rickroll")
                                  : ["START", "PRICING", "DOWNLOAD"].includes(e)
                                    ? Is(e.toLowerCase())
                                    : e === "SCAN"
                                      ? Zu()
                                      : e === "RESET"
                                        ? (tt.world.reset(),
                                          he(
                                            "View returned to its original projection.",
                                          ))
                                        : e === "CLEAR"
                                          ? he(
                                              "Start with one task. Grow into a workspace.",
                                            )
                                          : e === "ASCII"
                                            ? ((M.mosaic = !1),
                                              (tt.targetMosaic = 0),
                                              he("ASCII character raster on."))
                                            : e === "MOSAIC"
                                              ? ((M.mosaic = !0),
                                                (tt.targetMosaic = 1),
                                                he(
                                                  "Character block raster on.",
                                                ))
                                              : he(
                                                  `Unknown command: ${e.slice(0, 18)}. Type HELP.`,
                                                ),
      Me.tick());
  }
  function Cu() {
    let i = M.focus && !Zt.some((n) => n.id === M.focus),
      t = Zt.map((n) => `${n.id}:${n.label}:${n.range ? n.value : ""}`).join(
        "|",
      );
    if (t !== Nl) {
      Nl = t;
      let n = new Set(Zt.map((s) => s.id));
      for (let s of [...sa.children]) n.has(s.dataset.action) || s.remove();
      for (let s of Zt) {
        let r = sa.querySelector(`[data-action="${s.id}"]`);
        (r ||
          ((r = document.createElement(s.href ? "a" : "button")),
          (r.dataset.action = s.id),
          s.href &&
            ((r.href = s.href),
            (r.target = "_blank"),
            (r.rel = "noopener noreferrer")),
          r.addEventListener("focus", () => {
            ((M.focus = r.dataset.action),
              (M.hoverStart = performance.now()),
              Pl(r.dataset.action));
          }),
          r.addEventListener("blur", () => {
            M.focus === r.dataset.action && (M.focus = null);
          }),
          r.addEventListener("click", (o) => {
            (o.preventDefault(),
              Zt.find((l) => l.id === r.dataset.action)?.callback());
          }),
          r.addEventListener("keydown", (o) => {
            let l = Zt.find((c) => c.id === r.dataset.action);
            l?.range &&
              ["ArrowLeft", "ArrowRight", "Home", "End"].includes(o.key) &&
              (o.preventDefault(),
              o.stopPropagation(),
              l.onChange(
                o.key === "Home"
                  ? 0
                  : o.key === "End"
                    ? 1
                    : Math.max(
                        0,
                        Math.min(
                          1,
                          l.value + (o.key === "ArrowRight" ? 0.05 : -0.05),
                        ),
                      ),
              ));
          }),
          sa.append(r)),
          (r.textContent = s.label));
        let a = {
          cloud: "1",
          team: "2",
          apps: "3",
          config: "4",
          color: "C",
          story: "U",
          examples: "E",
          overview: "A",
          start: "G",
          help: "?",
          "secret-signal": "K",
          "rick-play": "P",
          "rick-replay": "0",
          "rick-return": "Escape",
          close: "Escape",
        };
        (a[s.id] && r.setAttribute("aria-keyshortcuts", a[s.id]),
          s.range &&
            (r.setAttribute("role", "slider"),
            r.setAttribute("aria-valuemin", "0"),
            r.setAttribute("aria-valuemax", "100"),
            r.setAttribute("aria-valuenow", String(Math.round(s.value * 100))),
            r.setAttribute("aria-label", s.label)));
      }
    }
    if (M.pendingFocus && Zt.length && !M.dialogClosing) {
      let n = M.pendingFocus;
      (n === "@list" &&
        (n = Zt.find((s) => s.id.startsWith("case-"))?.id || "saved-list"),
        n === "@detail" &&
          (n = Zt.some((s) => s.id === "detail-next")
            ? "detail-next"
            : "detail-return"),
        Zt.some((s) => s.id === n) ||
          (n = Zt.find((s) => s.id === M.mode)?.id || Zt[0].id),
        un(n));
    } else
      i &&
        Zt.length &&
        M.ready &&
        !M.dialogClosing &&
        un(Zt.find((n) => n.id === M.mode)?.id || Zt[0].id);
    let e = M.ready
      ? M.dialog === "message" || M.dialog === "usp" || M.dialog === "free"
        ? `${M.message.title}
${Qu(M.message)}`
        : M.dialog === "overview"
          ? `${$r.title}
${$r.body}`
          : M.dialog === "colors"
            ? `Choose one phosphor color: ${In.map((n) => n.label).join(", ")}. Live preview: ${bs()}. Hover, arrow keys or Tab recolor the interface immediately. Click or Enter keeps the color. Escape restores ${M.color}.`
            : M.dialog === "rickroll"
              ? `You have been rickrolled. A silent, two-second ASCII loop of Rick Astley dancing at a microphone, from Never Gonna Give You Up. ${Re.playing ? "Playing." : "Paused."} P toggles playback, 0 replays, and Escape closes the window. The clip starts paused when reduced motion is enabled.`
              : M.dialog === "list" || M.dialog === "saved"
                ? ca().map(
                    (n) =>
                      n.title +
                      `
` +
                      n.teaser,
                  ).join(`

`)
                : `Ardor. One agent. Every app. Any task.
Free plan: GPT-6 Astra and top GPT models, $0 to start. Generous token limits, with 10\xD7 usage in the limited-time promo.
${Ae[M.mode].name}
${Ae[M.mode].story.body}
Arrow keys select controls. Enter opens them. Shift with arrow keys rotates the image. This product explorer does not execute workspace tasks.`
      : "Abstract ASCII signal-genesis introduction. Press Enter or Escape to skip.";
    e !== Nu && ((Nu = e), (Pu.textContent = e));
  }
  function Yu(i) {
    if ((requestAnimationFrame(Yu), !tt || document.hidden)) {
      Il = i;
      return;
    }
    let t = Math.min(0.15, (i - Il) / 1e3 || 0.016);
    if (((Il = i), (M.now = i), M.dialogClosing && i - M.dialogClosing > 180)) {
      ((M.dialog = null),
        (M.dialogClosing = 0),
        (M.focus = null),
        (tt.worldVisibility = 1),
        (M.pendingFocus = M.modalOrigin));
      let s = ra;
      ((ra = null), s?.());
    }
    let e = tt.grid;
    if ((e.clear(), (Zt = []), M.phase === "intro")) {
      let s = hn.draw(e, i);
      if ((tt.setIntro(hn.presentation), hn.remaining(i) > 0)) {
        (Zt.push({
          id: "boot-skip",
          x: Math.floor((e.cols - 28) / 2),
          y: e.rows - 3,
          w: 28,
          h: 1,
          label: "Skip abstract introduction. Enter or Escape.",
          callback: Cl,
        }),
          (tt.boot = Math.min(1, (hn.elapsed(i) + 60) / 480)),
          (tt.worldVisibility = 0),
          e.flush(),
          Cu(),
          (tt.gain = M.gain * s),
          tt.draw(i, t),
          (tt.gain = M.gain));
        return;
      }
      ((M.phase = "reveal"), (M.revealAt = i), (M.pageStart = i), e.clear());
    }
    tt.setIntro(null);
    let n =
      M.phase === "reveal"
        ? Math.max(0, Math.min(1, (i - M.revealAt) / 1050))
        : 1;
    (n === 1 &&
      !M.ready &&
      ((M.ready = !0),
      (M.phase = "ready"),
      (M.pageStart = i),
      (M.pendingFocus = M.mode),
      (document.body.dataset.ready = "true")),
      DM(e),
      zM(e),
      PM(e),
      YM(e),
      Cu(),
      (tt.boot = 1),
      e.flush(n, !0),
      (tt.worldVisibility = M.dialog ? 0 : n),
      tt.draw(i, t));
  }
  function Du(i) {
    return [...Zt]
      .reverse()
      .find(
        (t) =>
          i.x >= t.x &&
          i.x < t.x + t.w &&
          i.y >= t.y - 0.2 &&
          i.y < t.y + t.h + 0.2,
      );
  }
  function Fu(i) {
    M.hover !== i &&
      ((M.hover = i),
      (M.hoverStart = performance.now()),
      M.dialog === "colors" &&
        i?.startsWith("color-") &&
        ((M.keyboard = !1), un(i), (M.hover = i)));
  }
  function wl(i) {
    let t = tt.rect;
    return (
      M.ready &&
      !M.dialog &&
      i.x >= t.x &&
      i.x < t.x + t.w &&
      i.y >= t.y &&
      i.y < t.y + t.h
    );
  }
  function XM() {
    (ze.addEventListener("pointermove", (e) => {
      if (!tt) return;
      let n = tt.locate(e.clientX, e.clientY);
      if (
        (tt.targetPointer.set(Ee ? 0 : n.u, Ee ? 0 : n.v),
        Wn.has(e.pointerId) &&
          Wn.set(e.pointerId, { x: e.clientX, y: e.clientY }),
        ge)
      ) {
        let r = e.clientX - ge.lastX,
          a = e.clientY - ge.lastY;
        if (
          ((ge.moved += Math.abs(r) + Math.abs(a)),
          (ge.lastX = e.clientX),
          (ge.lastY = e.clientY),
          Wn.size === 2)
        ) {
          let o = [...Wn.values()],
            l = Math.hypot(o[0].x - o[1].x, o[0].y - o[1].y);
          (ge.pinch &&
            ((tt.world.targetDistance = Math.max(
              9,
              Math.min(30, tt.world.targetDistance - (l - ge.pinch) * 0.035),
            )),
            (tt.world.hasZoomed = !0)),
            (ge.pinch = l),
            (ge.moved = 100));
        } else if (ge.region?.range) {
          let o = ge.region;
          o.onChange(Math.max(0, Math.min(1, (n.x - o.x - 1) / (o.w - 2))));
        } else
          ge.world &&
            ((tt.world.targetYaw -= r * 0.009),
            (tt.world.targetPitch = Math.max(
              0.14,
              Math.min(1.16, tt.world.targetPitch + a * 0.005),
            )),
            (tt.world.dragging = !0));
        return;
      }
      let s = Du(n);
      (Fu(s?.id || null),
        (ze.style.cursor = s ? "pointer" : wl(n) ? "grab" : "default"));
    }),
      ze.addEventListener("pointerdown", (e) => {
        if (!M.ready) {
          Cl();
          return;
        }
        let n = tt.locate(e.clientX, e.clientY),
          s = Du(n);
        ((M.keyboard = !1),
          s && ((M.focus = s.id), (M.hoverStart = performance.now()), Pl(s.id)),
          Wn.set(e.pointerId, { x: e.clientX, y: e.clientY }),
          ze.setPointerCapture(e.pointerId),
          (ge = {
            region: s,
            world: wl(n),
            lastX: e.clientX,
            lastY: e.clientY,
            moved: 0,
          }),
          s?.range &&
            s.onChange(Math.max(0, Math.min(1, (n.x - s.x - 1) / (s.w - 2)))));
      }),
      ze.addEventListener("pointerup", (e) => {
        (Wn.delete(e.pointerId),
          ge &&
            ge.moved < 7 &&
            ge.region &&
            !ge.region.range &&
            (Me.tick(), ge.region.callback()),
          (ge = null),
          (tt.world.dragging = !1));
      }));
    let i = () => {
      (Wn.clear(), (ge = null), (tt.world.dragging = !1));
    };
    (ze.addEventListener("pointercancel", i),
      ze.addEventListener("lostpointercapture", () => {
        Wn.size === 0 && i();
      }),
      ze.addEventListener("pointerleave", () => {
        (Fu(null), tt.targetPointer.set(0, 0));
      }),
      ze.addEventListener(
        "wheel",
        (e) => {
          let n = tt.locate(e.clientX, e.clientY);
          wl(n) && (e.preventDefault(), tt.world.zoom(e.deltaY > 0 ? 1 : -1));
        },
        { passive: !1 },
      ),
      Pe.addEventListener("focus", () => (M.commandFocused = !0)),
      Pe.addEventListener("blur", () => (M.commandFocused = !1)),
      Pe.addEventListener("keydown", (e) => {
        (e.key === "Tab" &&
          (e.preventDefault(),
          (M.keyboard = !0),
          un(Tl(Zt, "command", e.shiftKey))),
          e.key === "Enter" && (e.preventDefault(), Wu(Pe.value)),
          e.key === "Escape" && (e.preventDefault(), Pe.blur(), ze.focus()),
          e.key === "ArrowUp" &&
            (e.preventDefault(),
            (M.historyIndex = Math.max(0, M.historyIndex - 1)),
            (Pe.value = M.commandHistory[M.historyIndex] || "")),
          e.key === "ArrowDown" &&
            (e.preventDefault(),
            (M.historyIndex = Math.min(
              M.commandHistory.length,
              M.historyIndex + 1,
            )),
            (Pe.value = M.commandHistory[M.historyIndex] || "")));
      }),
      document.addEventListener("keydown", (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey || e.target === Pe) return;
        if (!M.ready) {
          (["Enter", " ", "Escape"].includes(e.key) &&
            (e.preventDefault(), (M.keyboard = !0), Cl()),
            e.key === "Tab" &&
              (e.preventDefault(), (M.keyboard = !0), un("boot-skip")));
          return;
        }
        let n = e.key,
          s = n.toLowerCase();
        if (n === "Escape") {
          (e.preventDefault(), (M.keyboard = !0), M.dialog ? ku() : un(M.mode));
          return;
        }
        if (n === "Tab") {
          (e.preventDefault(),
            (M.keyboard = !0),
            un(Tl(Zt, M.focus, e.shiftKey)));
          return;
        }
        let r = Zt.find((c) => c.id === M.focus);
        if (n === "Enter" || n === " ") {
          if ((e.preventDefault(), (M.keyboard = !0), e.repeat)) return;
          ((r || Zt.find((u) => u.id === M.mode) || Zt[0])?.callback(),
            Me.tick());
          return;
        }
        if (n.startsWith("Arrow")) {
          (e.preventDefault(),
            (M.keyboard = !0),
            e.shiftKey && !M.dialog
              ? (n === "ArrowLeft" && (tt.world.targetYaw += 0.16),
                n === "ArrowRight" && (tt.world.targetYaw -= 0.16),
                n === "ArrowUp" &&
                  (tt.world.targetPitch = Math.min(
                    1.16,
                    tt.world.targetPitch + 0.08,
                  )),
                n === "ArrowDown" &&
                  (tt.world.targetPitch = Math.max(
                    0.14,
                    tt.world.targetPitch - 0.08,
                  )))
              : r?.range && (n === "ArrowLeft" || n === "ArrowRight")
                ? r.onChange(
                    Math.max(
                      0,
                      Math.min(
                        1,
                        r.value + (n === "ArrowRight" ? 0.05 : -0.05),
                      ),
                    ),
                  )
                : un(Uu(Zt, M.focus, n)));
          return;
        }
        if (n === "Home" || n === "End") {
          (e.preventDefault(),
            (M.keyboard = !0),
            r?.range
              ? r.onChange(n === "Home" ? 0 : 1)
              : un(Zt[n === "Home" ? 0 : Zt.length - 1]?.id));
          return;
        }
        if (n === "PageDown" || n === "PageUp") {
          let c = n === "PageDown" ? 1 : -1;
          (e.preventDefault(),
            ["message", "overview", "usp", "free"].includes(M.dialog)
              ? Fl(c)
              : (M.dialog === "list" || M.dialog === "saved") &&
                ((M.listPage = Math.max(
                  0,
                  Math.min(Math.ceil(ca().length / 4) - 1, M.listPage + c),
                )),
                (M.selection = M.listPage * 4),
                (M.pendingFocus = "@list"),
                (M.detailStart = performance.now())));
          return;
        }
        if (M.dialog === "colors" && /^[1-9]$/.test(n) && In[Number(n) - 1]) {
          (e.preventDefault(), Bu(In[Number(n) - 1].id));
          return;
        }
        if (M.dialog === "rickroll") {
          (s === "p" || n === "0") &&
            (e.preventDefault(), e.repeat || (s === "p" ? Hu() : Gu()));
          return;
        }
        if (M.dialog === "config") {
          (s === "b" && (e.preventDefault(), oa()),
            s === "c" && (e.preventDefault(), Ki()),
            s === "m" && (e.preventDefault(), la()));
          return;
        }
        if (M.dialog) return;
        let a = { 1: "cloud", 2: "team", 3: "apps" }[n];
        if (a) {
          (e.preventDefault(), (M.keyboard = !0), dn(a), un(a));
          return;
        }
        let o = {
            4: () => oe("free", ardorFree),
            5: () => oe("config"),
            "?": () => oe("help"),
            F1: () => oe("help"),
            "/": Dl,
            c: Ki,
            u: aa,
            e: () => oe("list"),
            a: () => oe("overview"),
            g: () => Is("start"),
            k: () => oe("rickroll"),
            m: la,
            t: Ol,
            b: oa,
            s: Zu,
            r: () => {
              (tt.world.reset(),
                he("View reset. Shift + arrows rotates the image."));
            },
            "+": () => tt.world.zoom(-1),
            "=": () => tt.world.zoom(-1),
            "-": () => tt.world.zoom(1),
          },
          l = o[n] || o[s];
        l && (e.preventDefault(), (M.keyboard = !0), e.repeat || l());
      }));
    let t;
    (window.addEventListener("resize", () => {
      (clearTimeout(t),
        (t = setTimeout(() => {
          if (M.commandFocused && innerWidth < 700) return;
          let e = Ou();
          ((M.mobile = e.mobile),
            tt.grid.cols !== e.cols
              ? (tt.reflow(e.cols, e.rows, e.worldRect), (Nl = ""))
              : tt.resizeCanvas());
        }, 100)));
    }),
      window.addEventListener("hashchange", () => {
        let e = Object.keys(Ae).find(
          (n) =>
            Ae[n].slug === location.hash.slice(1) ||
            n === location.hash.slice(1),
        );
        e && dn(e);
      }),
      document.addEventListener("visibilitychange", () => {
        (Re.suspend(performance.now()),
          Me.ctx &&
            M.sound &&
            (document.hidden
              ? Me.ctx.suspend()
              : Me.ctx.resume().catch(() => {})));
      }));
  }
  function KM(i) {
    let t = Zt.find((o) => o.id === i);
    if (!t) return null;
    let e = ((t.x + t.w / 2) / tt.grid.cols) * 2 - 1,
      n = 1 - ((t.y + 0.5) / tt.grid.rows) * 2,
      s = e,
      r = n;
    for (let o = 0; o < 12; o++) {
      let l = 1 - Math.min((s * s + r * r) * 0.45, 1),
        c = s * (1 + r * r * tt.curvature) + tt.pointer.x * 0.009 * l,
        u = r * (1 + s * s * tt.curvature * 0.72) + tt.pointer.y * 0.009 * l;
      ((s += (e - c) * 0.8), (r += (n - u) * 0.8));
    }
    let a = ze.getBoundingClientRect();
    return {
      x: a.x + (s * 0.5 + 0.5) * a.width,
      y: a.y + (1 - (r * 0.5 + 0.5)) * a.height,
    };
  }
  document
    .getElementById("reconnect")
    .addEventListener("click", () => location.reload());
  async function $M() {
    await document.fonts.load("24px Terminal");
    try {
      let i = Ou();
      ((M.mobile = i.mobile),
        (tt = new jr(ze, {
          ...i,
          introMark: Ul,
          onScanProgress: qM,
          onScanComplete: jM,
          onError: () => {
            document.getElementById("fallback").hidden = !1;
          },
        })),
        (tt.world.auto = M.auto),
        tt.setColor(In.find((e) => e.id === M.color)),
        (tt.compositeUniforms.uScan.value = -1),
        (M.logAt = performance.now()),
        (M.pageStart = M.logAt),
        XM());
      let t = {
          city: "cloud",
          build: "cloud",
          signal: "team",
          connect: "team",
          archive: "apps",
          run: "apps",
        },
        e =
          Object.keys(Ae).find(
            (n) =>
              Ae[n].slug === location.hash.slice(1) ||
              n === location.hash.slice(1),
          ) || t[location.hash.slice(1)];
      (e && e !== "cloud" && dn(e),
        (window.__ardor = {
          get status() {
            return {
              renderer: "single-character-matrix",
              palette: "solid-phosphor",
              color: bs(),
              committedColor: M.color,
              colorPreview: M.colorPreview,
              phosphor: tt.color.toArray(),
              ready: M.ready,
              phase: M.phase,
              cols: tt.grid.cols,
              rows: tt.grid.rows,
              mode: M.mode,
              view: Ae[M.mode].slug,
              introPhase: hn.phase,
              introElapsed: hn.started === null ? 0 : M.now - hn.started,
              introLogo: tt.compositeUniforms.uIntro.value.toArray(),
              introClearance:
                M.phase === "intro" ? hn.presentation.clearance : 0,
              focus: M.focus,
              keyboard: M.keyboard,
              scanning: M.scanning,
              scanCount: M.scanCount,
              savedCount: Yn.length,
              dialog: M.dialog,
              message: M.message?.id,
              category: M.category,
              detailPage: M.detailPage,
              detailPages: M.detailPages,
              listPage: M.listPage,
              auto: M.auto,
              sound: M.sound,
              mosaic: M.mosaic,
              crt: M.crt,
              curvature: M.lens,
              gain: M.gain,
              glow: M.glow,
              webgl: tt.world.alive,
              sceneYaw: tt.world.yaw,
              sceneTargetYaw: tt.world.targetYaw,
              sceneRotationY: tt.world.groups[tt.world.mode].rotation.y,
              sceneDistance: tt.world.distance,
              sceneComponents: tt.world.components,
              lastLink: M.lastLink,
              source: Ss.home,
              reducedMotion: Ee,
              logoFrame: Ul.frame,
              rickroll: {
                active: Re.active,
                playing: Re.playing,
                frame: Re.frame,
                frameCount: Re.frameCount,
                position: Re.position,
                duration: Re.duration,
              },
            };
          },
          hitTarget: KM,
          get controls() {
            return Zt.map(
              ({ id: n, label: s, x: r, y: a, w: o, h: l, href: c }) => ({
                id: n,
                label: s,
                x: r,
                y: a,
                w: o,
                h: l,
                href: c,
              }),
            );
          },
          get copy() {
            return Pu.textContent;
          },
          get text() {
            return tt.grid.toLines();
          },
        }),
        requestAnimationFrame(Yu));
    } catch (i) {
      (console.error("ARDOR terminal initialization failed:", i),
        (document.getElementById("fallback").hidden = !1));
    }
  }
  $M();
})();
