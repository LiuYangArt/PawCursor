(() => {
  if (!window.CatController || !window.CatRig || !window.CatClips) return false;
  const image = document.createElement("canvas");
  const ctx = image.getContext("2d", { willReadFrequently: true });
  const names = ["black", "orange", "snow", "calico", "silver", "mackerel", "tuxedo", "maine"];
  const palette = [
    ["#fffdf8", "#716f78", "#55a5a1", null],
    ["#fff1d8", "#844b32", "#e6ba50", null],
    ["#b8c1cc", "#384354", "#a7ce6b", "#424855"],
    ["#b48659", "#55301f", "#c2da73", "#4d3027"],
  ];
  palette.forEach(([fur, rim, eye, stripe], index) => {
    CatRig.COATS[names[index + 2]] = {
      ...CatRig.COATS.orange,
      fur,
      rim,
      eye,
      stripe: null,
      lid: "#342e33",
      pupil: "#241f28",
      mouth: "#aa445a",
    };
  });
  // 奶牛猫：保留原版黑猫漆黑皮毛与亮琥珀金眼环，叠加 3D JB 脸白面罩、粉鼻与 360° 鲜红项圈
  CatRig.COATS.tuxedo = {
    ...CatRig.COATS.black,
    label: "Tuxedo cat",
  };
  // 缅因猫：保留原版橘猫亮橘毛色与虎斑，叠加耳内白毛、两侧尖刺大腮帮炸毛与蓬松大扫帚尾
  CatRig.COATS.maine = {
    ...CatRig.COATS.orange,
    label: "Maine Coon cat",
  };
  // Project the rig's ellipsoids into a small depth buffer before applying pigment.
  // The part nearest to the camera owns each sample. Depth also determines the
  // material coordinates, so the opposite side of a head cannot show through.
  const layer = document.createElement("canvas");
  const surface = layer.getContext("2d");
  let depth, owner, rgba, colors, gap;
  let rMinX = 0,
    rMaxX = -1,
    rMinY = 0,
    rMaxY = -1;
  let pMinX = 0,
    pMaxX = -1,
    pMinY = 0,
    pMaxY = -1;
  let rasterDirtyInit = true;
  function prepare(width, height) {
    if (layer.width === width && layer.height === height && rgba) return;
    layer.width = width;
    layer.height = height;
    depth = new Float32Array(width * height);
    gap = new Float32Array(width * height);
    owner = new Uint8Array(width * height);
    rgba = surface.createImageData(width, height);
    colors = new Uint32Array(rgba.data.buffer);
    gap.fill(4);
    depth.fill(-Infinity);
    owner.fill(255);
    colors.fill(0);
    pMinX = 0;
    pMaxX = -1;
    pMinY = 0;
    pMaxY = -1;
    rasterDirtyInit = false;
  }
  function clearRectArrays(width, x0, y0, x1, y1, clearPaws) {
    if (x1 < x0 || y1 < y0) return;
    for (let y = y0; y <= y1; y++) {
      const start = y * width + x0;
      const end = y * width + x1 + 1;
      gap.fill(4, start, end);
      depth.fill(-Infinity, start, end);
      owner.fill(255, start, end);
      colors.fill(0, start, end);
      if (clearPaws && pawColors) pawColors.fill(0, start, end);
    }
  }
  function raster(s, scale, width, height, ox, oy, clearPaws) {
    if (rasterDirtyInit) {
      gap.fill(4);
      depth.fill(-Infinity);
      owner.fill(255);
      colors.fill(0);
      if (clearPaws && pawColors) pawColors.fill(0);
      rasterDirtyInit = false;
    } else if (pMaxX >= pMinX && pMaxY >= pMinY) {
      clearRectArrays(width, pMinX, pMinY, pMaxX, pMaxY, clearPaws);
    }
    let minX = width,
      maxX = -1,
      minY = height,
      maxY = -1;
    for (let i = 0; i < s.count; i++) {
      const cx = (s.x[i] - ox) * scale - 0.5,
        cy = (s.y[i] - oy) * scale - 0.5;
      const radius = Math.sqrt(s.radius2[i]) * scale + 2 * scale;
      const y0 = Math.max(0, Math.ceil(cy - radius)),
        y1 = Math.min(height - 1, Math.floor(cy + radius));
      const x0 = Math.max(0, Math.ceil(cx - radius)),
        x1 = Math.min(width - 1, Math.floor(cx + radius));
      if (x0 > x1 || y0 > y1) continue;
      if (x0 < minX) minX = x0;
      if (x1 > maxX) maxX = x1;
      if (y0 < minY) minY = y0;
      if (y1 > maxY) maxY = y1;
      const xx = s.xx[i] / (scale * scale),
        xy = (2 * s.xy[i]) / (scale * scale),
        yy = s.yy[i] / (scale * scale);
      const zx = s.zx[i] / scale,
        zy = s.zy[i] / scale,
        zz = s.zz[i],
        base = s.d[i];
      for (let y = y0; y <= y1; y++) {
        const dy = y - cy,
          c = 1 - yy * dy * dy,
          b = xy * dy,
          z = base + zy * dy;
        let index = y * width + x0;
        for (let x = x0; x <= x1; x++, index++) {
          const dx = x - cx,
            q = c - dx * (dx * xx + b);
          if (q > 0) {
            const front = z + zx * dx + Math.sqrt(zz * q);
            if (gap[index] !== 0 || front > depth[index]) {
              gap[index] = 0;
              depth[index] = front;
              owner[index] = i;
            }
          } else if (q > -0.65 && gap[index] > 0) {
            const r = Math.sqrt(1 - q),
              distance = ((r - 1) * Math.sqrt(dx * dx + dy * dy)) / (r * scale);
            if (distance < gap[index]) {
              gap[index] = distance || 1e-6;
              depth[index] = base + (zy * dy + zx * dx) / r;
              owner[index] = i;
            }
          }
        }
      }
    }
    rMinX = minX;
    rMaxX = maxX;
    rMinY = minY;
    rMaxY = maxY;
    pMinX = minX;
    pMaxX = maxX;
    pMinY = minY;
    pMaxY = maxY;
  }
  const ink = (rgb) => (0xff000000 | ((rgb & 255) << 16) | (rgb & 0xff00) | (rgb >>> 16)) >>> 0;
  const charcoal = ink(0x292530),
    amber = ink(0xeb8935),
    grey = ink(0x868a94),
    pureWhite = ink(0xfcfbf8),
    pinkNose = ink(0xe9838f),
    redCollar = ink(0xe6241b);
  // 缅因猫：头骨两侧 3 簇清晰张开的尖刺大腮毛（走原生 Eq.skull 自动包进纯白贴纸轮廓）
  CatRig.ANIMALS.cat.skull = () => {
    if (CatRig.coat !== "maine") return [];
    const tufts = [];
    for (const s of [-1, 1]) {
      // 上簇：耳下颊侧向外微挑的利落大毛尖
      tufts.push([
        { x: s * 22.0, y: -3.0, z: 2.4, r: [6.5, 3.6, 4.8] },
        { x: s * 33.8, y: -1.2, z: 0.8, r: [3.8, 2.0, 2.7] },
        { x: s * 44.5, y: 0.2, z: -0.6, r: [1.35, 0.85, 1.15] },
      ]);
      // 中簇：最外张的招牌尖刺大腮毛
      tufts.push([
        { x: s * 23.0, y: -9.2, z: 3.0, r: [7.2, 3.8, 5.2] },
        { x: s * 35.8, y: -10.2, z: 1.0, r: [4.0, 2.1, 2.9] },
        { x: s * 47.0, y: -11.2, z: -0.6, r: [1.35, 0.85, 1.15] },
      ]);
      // 下簇：腮底外展托住下颌的毛尖
      tufts.push([
        { x: s * 19.5, y: -14.6, z: 2.8, r: [6.0, 3.2, 4.4] },
        { x: s * 29.8, y: -16.4, z: 0.8, r: [3.3, 1.8, 2.4] },
        { x: s * 37.5, y: -17.8, z: -0.6, r: [1.25, 0.8, 1.1] },
      ]);
    }
    return tufts;
  };
  // 缅因猫：沿原生尾骨中后段叠加圆润饱满、柔和上翘的大松鼠毛棒尾（无尖角，走原生 Eq.lumps 自动带白描边）
  CatRig.ANIMALS.cat.lumps = (bones, pose, h) => {
    if (CatRig.coat !== "maine") return [];
    const tail = bones.tail;
    if (!tail || tail.length < 13) return [];
    const spread = h.len(h.sub(tail[12], tail[0]));
    const fluff = h.clamp((spread - 18) / 14, 0.25, 1.0);
    // 坐姿/趴姿尾巴平放时，后半段柔和向上微翘成饱满圆弧
    const tailDirAll = h.nrm(h.sub(tail[12], tail[0]));
    const horiz = h.clamp(1 - Math.abs(tailDirAll.y) * 1.15, 0, 1);
    const up = h.V(0, 1, 0);
    const plume = [];
    const lifted = (i) => {
      const f = h.clamp((i - 3) / 9, 0, 1);
      const liftY = Math.pow(f, 1.85) * 12.0 * horiz * fluff;
      return h.add(tail[i], up, liftY);
    };
    const radiusAt = (f) => (5.0 + 8.6 * Math.pow(Math.sin(f * Math.PI * 0.62 + 0.16), 0.75)) * fluff;
    for (let i = 3; i <= 12; i++) {
      const f = (i - 3) / 9;
      const p = lifted(i);
      plume.push({ p, r: radiusAt(f) });
      if (i < 12) {
        const mid = h.lerpV(p, lifted(i + 1), 0.5);
        plume.push({ p: mid, r: radiusAt((i - 2.5) / 9) });
      }
    }
    return [plume];
  };
  function forehead(x, y, z) {
    // Heart on the forward crown. Its two lobes and point curve with the skull.
    if (z <= 0 || y <= 0) return 0;
    const u = Math.abs(x) / 9.5;
    if (u >= 1) return 0;
    const v = 0.75 * z - 0.661 * y;
    const top = -1.8 - 5.9 * Math.sqrt(4 * u * (1 - u));
    const bottom = 9.2 - 11 * u * Math.sqrt(u);
    return v >= top && v <= bottom ? grey : 0;
  }
  function face(key, x, y, z, band, cream) {
    if (key === "snow") return forehead(x, y, z);
    if (key === "tuxedo") {
      // JB 脸奶牛猫：清秀窄长圆顶白鼻梁 + 圆润白嘴套 + 居中珊瑚粉小倒三角鼻头
      if (z < 6) return 0;
      const a = Math.abs(x);
      // 珊瑚粉倒三角鼻（位于鼻梁底部与白嘴套交界处）
      if (z > 11 && y >= -5.5 && y <= -1.7) {
        const t = (y + 5.5) / 3.8;
        if (a <= 2.75 * Math.pow(t, 0.72) + 0.22) return pinkNose;
      }
      // 圆顶窄长白鼻梁（与眼眶上沿平齐，两眼之间留舒适黑边）
      const inBridge = (y >= -5.6 && y <= 6.2 && a <= 3.7) || (y > 6.2 && x * x + (y - 6.2) * (y - 6.2) <= 3.7 * 3.7);
      // 圆润白嘴套/下巴
      const inMuzzle = (x * x) / (11.5 * 11.5) + ((y + 10.0) * (y + 10.0)) / (7.0 * 7.0) <= 1.0;
      // 柔和过渡肩角
      const inJoin = y >= -8.0 && y <= -3.5 && a <= 3.7 + ((-3.5 - y) / 4.5) * 4.8;
      return inBridge || inMuzzle || inJoin ? pureWhite : 0;
    }
    if (key === "maine") {
      // 保持干净纯粹亮橘毛面（由原生 rim 折线表现腮毛层次，避免侧视产生杂乱硬色块）
      return 0;
    }
    if (key === "calico") {
      const offset = 3 * Math.sin(0.14 * z) + 0.12 * y;
      if (x < offset - 2 && y > 4.1 + 0.011 * z * z - 0.27 * Math.abs(x)) return charcoal;
      if (x > offset + 1 && y > 5 + 0.008 * z * z - 0.35 * x) return amber;
      return 0;
    }
    if (z < 7) return 0;
    const a = Math.abs(x);
    if (y < -3 && (x * x) / 113 + ((y + 9) * (y + 9)) / 26 < 1) return cream;
    if (y > 6 && (a < 0.17 * (y - 5) || Math.abs(a - 4.6 - 0.2 * y) < 0.17 * (y - 7))) return band;
    if (a > 16 && a < 25 && Math.abs(Math.abs(y + 0.18 * (a - 16) + 3) - 2.5) < 1.3) return band;
    return 0;
  }
  let mainePawsReady = false;
  let maineOx = -82,
    maineOy = -150,
    maineScale = 2;
  let maineX0 = 0,
    maineY0 = 0,
    maineW = 0,
    maineH = 0;
  let pawPrevX0 = 0,
    pawPrevY0 = 0,
    pawPrevX1 = -1,
    pawPrevY1 = -1;
  const pawLayer = document.createElement("canvas");
  const pawSurface = pawLayer.getContext("2d");
  let pawRgba, pawColors;
  function preparePaws(width, height) {
    if (pawLayer.width === width && pawLayer.height === height && pawRgba) return;
    pawLayer.width = width;
    pawLayer.height = height;
    pawRgba = pawSurface.createImageData(width, height);
    pawColors = new Uint32Array(pawRgba.data.buffer);
    pawColors.fill(0);
    pawPrevX0 = 0;
    pawPrevY0 = 0;
    pawPrevX1 = -1;
    pawPrevY1 = -1;
  }
  // 在原版橘猫虎斑 nV() 之后、立体轮廓线 rim 之前叠画缅因猫纯白手套与白胸毛，仅绘制紧包围盒！
  CatRig.ANIMALS.cat.face = (g) => {
    if (CatRig.coat !== "maine" || !mainePawsReady || maineW <= 0 || maineH <= 0) return;
    g.drawImage(
      pawLayer,
      maineX0,
      maineY0,
      maineW,
      maineH,
      maineOx + maineX0 / maineScale,
      maineOy + maineY0 / maineScale,
      maineW / maineScale,
      maineH / maineScale,
    );
  };
  CatRig.ANIMALS.cat.paint = (g, bones, pose, h) => {
    const key = CatRig.coat;
    mainePawsReady = false;
    if (key === "black" || key === "orange") return;
    const s = h.surfaces,
      scale = g.getTransform().a <= 1.25 ? 1.5 : 2;
    const width = Math.round(164 * scale),
      height = Math.round(196 * scale);
    const ox = -82,
      oy = -150;
    prepare(width, height);
    const maine = key === "maine";
    if (maine) {
      preparePaws(width, height);
      if (pawPrevX1 >= pawPrevX0 && pawPrevY1 >= pawPrevY0) {
        for (let py = pawPrevY0; py <= pawPrevY1; py++) {
          pawColors.fill(0, py * width + pawPrevX0, py * width + pawPrevX1 + 1);
        }
      }
      maineOx = ox;
      maineOy = oy;
      maineScale = scale;
    }
    raster(s, scale, width, height, ox, oy, false);
    if (rMaxX < rMinX || rMaxY < rMinY) return;
    const head = bones.head,
      axes = bones.headAxes;
    const hx = h.cross(axes.y, axes.z),
      hy = h.cross(axes.z, axes.x),
      hz = h.cross(axes.x, axes.y);
    const inv = 1 / h.dot(hx, axes.x);
    const base = bones.pelvis,
      spine = h.sub(bones.chest, base);
    const len = Math.max(1, h.len(spine)),
      along = h.nrm(spine),
      up = h.back(bones);
    const lateral = h.nrm(h.cross(up, along)),
      back = h.cross(along, lateral);
    const silver = key === "silver",
      calico = key === "calico",
      tuxedo = key === "tuxedo";
    const band = ink(silver ? 0x47505d : 0x503129),
      cream = ink(silver ? 0xebf1ef : 0xf6d6a6);
    const parts = [null, bones.legFL, bones.legFR, bones.legBL, bones.legBR];
    const firstTail = s.part.indexOf(h.TAIL);
    let tailEnd = firstTail;
    while (tailEnd + 1 < s.count && s.part[tailEnd + 1] === h.TAIL) tailEnd++;
    // 奶牛猫 3D 环绕红项圈参数：绑定真实颈关节 bones.neck（绝不随水平脊柱跑到腰/后背！）
    const headUp = h.nrm(axes.y);
    const headFwd = h.nrm(axes.z);
    // 颈部项圈环心紧贴头骨底缘与脖颈交界处；轴向结合头骨朝上与胸->头颈向，坐/走/趴/伸爪/睡均严格卡在脖子上
    const neckVec = h.nrm(h.sub(head, bones.neck));
    const collarAxis = h.nrm(h.add(headUp, neckVec, 0.55));
    const collarOrigin = h.lerpV(bones.neck, head, 0.12);
    // 缅因猫左右耳内白色三角耳毛：用投影 2D 耳轴坐标绘制，彻底消除 6 球拼耳缝隙横纹断裂！
    const headFacingCam = headFwd.y * h.SE + headFwd.z * h.CE;
    const earFrontVis = headFacingCam > -0.14;
    const makeEar2D = (ear) => {
      const b2 = h.project(ear.base);
      const t2 = h.project(ear.tip);
      const vx = t2.x - b2.x,
        vy = t2.y - b2.y;
      const elen = Math.max(1, Math.hypot(vx, vy));
      const ux = vx / elen,
        uy = vy / elen;
      return { bx: b2.x, by: b2.y, len: elen, ux, uy, sx: -uy, sy: ux };
    };
    const earL2 = maine ? makeEar2D(bones.earL) : null;
    const earR2 = maine ? makeEar2D(bones.earR) : null;
    for (let row = rMinY; row <= rMaxY; row++) {
      const v = oy + (row + 0.5) / scale;
      let i = row * width + rMinX;
      for (let col = rMinX; col <= rMaxX; col++, i++) {
        const j = owner[i];
        if (j === 255) continue;
        const id = s.part[j];
        if (key === "snow" && id !== h.SKULL) continue;
        if (tuxedo && id !== h.SKULL && id !== h.BODY && !parts[id]) continue;
        if (maine && id !== h.SKULL && id !== h.BODY && id !== h.EARL && id !== h.EARR && !parts[id]) continue;
        if (id === h.EARL || id === h.EARR) {
          if (calico) {
            colors[i] = id === h.EARL ? amber : charcoal;
          } else if (maine && earFrontVis) {
            const px = ox + (col + 0.5) / scale,
              py = v;
            const eb = id === h.EARL ? earL2 : earR2;
            const rx = px - eb.bx,
              ry = py - eb.by;
            const eu = (rx * eb.ux + ry * eb.uy) / eb.len;
            const ev = Math.abs(rx * eb.sx + ry * eb.sy);
            const faceScale = 0.52 + 0.48 * Math.max(0, headFacingCam);
            if (eu >= 0.24 && eu <= 0.78) {
              const halfW = 4.6 * faceScale * Math.pow(1 - (eu - 0.24) / 0.56, 0.78);
              if (ev <= halfW) colors[i] = pureWhite;
            }
          }
          continue;
        }
        if (id === h.TAIL) {
          const f = (j - firstTail) / (tailEnd - firstTail);
          if (calico) colors[i] = f > 0.69 ? charcoal : f > 0.32 ? amber : 0;
          else if (f > 0.89 || (f * 5.5) % 1 < 0.37) colors[i] = band;
          continue;
        }
        const x = ox + (col + 0.5) / scale;
        const y = depth[i] * h.SE - v * h.CE,
          z = depth[i] * h.CE + v * h.SE;
        if (id === h.SKULL) {
          const dx = x - head.x,
            dy = y - head.y,
            dz = z - head.z;
          colors[i] = face(
            key,
            (dx * hx.x + dy * hx.y + dz * hx.z) * inv,
            (dx * hy.x + dy * hy.y + dz * hy.z) * inv,
            (dx * hz.x + dy * hz.y + dz * hz.z) * inv,
            band,
            cream,
          );
        } else if (id === h.BODY) {
          if (maine) {
            const cx = x - bones.chest.x,
              cy = y - bones.chest.y,
              cz = z - bones.chest.z;
            const chestDist2 = cx * cx + cy * cy + cz * cz;
            if (chestDist2 < 23 * 23) {
              const dx = x - base.x,
                dy = y - base.y,
                dz = z - base.z;
              const u = (dx * along.x + dy * along.y + dz * along.z) / len;
              const b = dx * back.x + dy * back.y + dz * back.z;
              const w = dx * lateral.x + dy * lateral.y + dz * lateral.z;
              const sitUp = h.clamp(bones._.up || 0, 0, 1);
              const frontOk = sitUp > 0.45 ? b < -4.5 : b < 2.2 && u > 0.78;
              if (frontOk) {
                const uLowBase = 0.56 * sitUp + 0.80 * (1 - sitUp);
                const tuftWave = 0.085 * Math.cos(w * 0.72) + 0.03 * Math.cos(w * 1.45);
                const uLow = uLowBase + w * w * 0.0024 - tuftWave;
                const uHigh = 1.54;
                const halfW = (10.2 - 1.2 * (1 - sitUp)) * (0.72 + 0.28 * Math.min(1, Math.max(0, (u - uLowBase) / 0.55)));
                if (u >= uLow && u <= uHigh && Math.abs(w) <= halfW) pawColors[i] = pureWhite;
              }
            }
            continue;
          }
          if (tuxedo) {
            const rx = x - collarOrigin.x,
              ry = y - collarOrigin.y,
              rz = z - collarOrigin.z;
            const dist2 = rx * rx + ry * ry + rz * rz;
            if (dist2 < 18.2 * 18.2) {
              const axial = rx * collarAxis.x + ry * collarAxis.y + rz * collarAxis.z;
              const fwd = rx * headFwd.x + ry * headFwd.y + rz * headFwd.z;
              const targetAxial = -2.9 - 0.12 * Math.max(-10, Math.min(14, fwd));
              if (Math.abs(axial - targetAxial) < 2.15) colors[i] = redCollar;
            }
            continue;
          }
          const dx = x - base.x,
            dy = y - base.y,
            dz = z - base.z;
          const u = (dx * along.x + dy * along.y + dz * along.z) / len;
          const b = dx * back.x + dy * back.y + dz * back.z;
          const w = dx * lateral.x + dy * lateral.y + dz * lateral.z;
          if (calico) {
            if (u < 0.31 + 0.12 * Math.sin(w * 0.25) && b > -0.33 * w - 3) colors[i] = charcoal;
            else if (u > 0.42 - 0.14 * Math.cos(b * 0.4) && u < 1.24 && b > 0.33 * w - 2.2) colors[i] = amber;
            else if ((u - 0.19) ** 2 * 800 + (b + 6) ** 2 < 32 && w > 0) colors[i] = amber;
          } else if (u < 1.08) {
            const spiral = ((u - 0.03) * len) ** 2 + (b - 1) ** 2;
            const t = u * (silver ? 3 : 4) + 0.09 * Math.sin(b * 0.25);
            if (silver && u < 0.47 && Math.abs(w) > 8 && spiral < 143) {
              if (spiral < 19 || (spiral > 58 && spiral < 126)) colors[i] = band;
            } else if (b > -5 && Math.abs(t - Math.round(t)) < 0.038 + 0.16 * Math.min(1, (b + 5) / 16))
              colors[i] = band;
          }
        } else if (parts[id] && tuxedo) {
          const leg = parts[id];
          const foot = leg.foot || leg.paw;
          const rf2 = (x - foot.x) ** 2 + (y - foot.y) ** 2 + (z - foot.z) ** 2;
          if (id < 3) {
            const kp = h.sub(leg.paw, leg.knee);
            const kpLen2 = Math.max(1, kp.x * kp.x + kp.y * kp.y + kp.z * kp.z);
            const t = ((x - leg.knee.x) * kp.x + (y - leg.knee.y) * kp.y + (z - leg.knee.z) * kp.z) / kpLen2;
            if (rf2 < 10.0 * 10.0 || t > 0.56) colors[i] = pureWhite;
          } else {
            if (rf2 < 8.4 * 8.4) colors[i] = pureWhite;
          }
        } else if (parts[id] && maine) {
          const leg = parts[id];
          const foot = leg.foot || leg.paw;
          const rf2 = (x - foot.x) ** 2 + (y - foot.y) ** 2 + (z - foot.z) ** 2;
          const rLim = id < 3 ? 8.2 : 7.8;
          if (rf2 < rLim * rLim) pawColors[i] = pureWhite;
        } else if (parts[id] && calico) {
          const leg = parts[id];
          const dist = Math.hypot(x - leg.hip.x, y - leg.hip.y, z - leg.hip.z);
          if (id === 4 && dist < 12) colors[i] = amber;
          if (id === 3 && dist < 10) colors[i] = charcoal;
          if (id === 2 && dist < 9) colors[i] = amber;
        } else if (parts[id] && !calico) {
          const foot = parts[id].paw;
          const r = (x - foot.x) ** 2 + (y - foot.y) ** 2 + (z - foot.z) ** 2;
          if (r < 105 && id < 3) colors[i] = cream;
          else if ((r > 70 && r < 108) || (r > 167 && r < 220)) colors[i] = band;
        }
      }
    }
    const rw = rMaxX - rMinX + 1,
      rh = rMaxY - rMinY + 1;
    surface.putImageData(rgba, 0, 0, rMinX, rMinY, rw, rh);
    g.drawImage(layer, rMinX, rMinY, rw, rh, ox + rMinX / scale, oy + rMinY / scale, rw / scale, rh / scale);
    if (maine) {
      pawSurface.putImageData(pawRgba, 0, 0, rMinX, rMinY, rw, rh);
      maineX0 = rMinX;
      maineY0 = rMinY;
      maineW = rw;
      maineH = rh;
      pawPrevX0 = rMinX;
      pawPrevY0 = rMinY;
      pawPrevX1 = rMaxX;
      pawPrevY1 = rMaxY;
      mainePawsReady = true;
    }
  };
  let cat,
    prevX,
    prevY,
    last,
    holding = false,
    hit = 0,
    voice = 0,
    busyBefore = false,
    pending = 0;
  let sharedU32 = null,
    prevCanvasSize = 0,
    prevCanvasY0 = 0,
    prevCanvasY1 = -1;
  function stepAndRender(
    px,
    py,
    w,
    h,
    dpi,
    zoom,
    size,
    coat,
    press,
    wheel,
    reset,
    testTime,
    grab,
    busy,
    volume,
    demo,
  ) {
    const stamp = testTime >= 0 ? testTime : performance.now(),
      x = px / dpi,
      y = py / dpi;
    CatRig.coat = names[coat];
    CatClips.animal = CatRig.animal;
    CatRig.COLORS.sticker = coat === 2 ? "#807f8c" : coat === 3 ? "#8b695b" : "#f6f6f3";
    if (!cat || reset) {
      cat = CatController.create({ x, y, scale: zoom, reducedMotion: false });
      prevX = prevY = undefined;
      last = stamp - 16;
      holding = false;
      pending = 0;
      cat.on("hit", (e) => (hit = e.side === "both" ? 3 : e.side === "right" ? 2 : 1));
      cat.on("meow", () => (voice = 1));
    }
    hit = voice = 0;
    cat.setBounds(w / dpi, h / dpi);
    cat.setScale(zoom);
    if (x !== prevX || y !== prevY) {
      cat.pointerMove(x, y, stamp);
      prevX = x;
      prevY = y;
    }
    if (reset || busyBefore !== !!busy) cat.setLoading(!!busy);
    busyBefore = !!busy;
    if (press) cat.press(["", "left", "right", "both"][press], x, y, stamp);
    if (wheel) cat.scroll(0, wheel, stamp);
    if (volume) pending = volume;
    if (pending && cat.state !== "spinFall") {
      cat.meow(pending > 0 ? 1 : 0);
      pending = 0;
    }
    if (grab && !holding) holding = cat.grab({ height: 13, dy: 9 });
    if (!grab && holding) {
      cat.drop();
      holding = false;
    }
    if (demo) cat.trigger(demo);
    const frame = cat.update(Math.min(0.05, Math.max(0.001, (stamp - last) / 1000)), stamp);
    last = stamp;
    if (image.width !== size) {
      image.width = image.height = size;
      prevCanvasSize = size;
      prevCanvasY0 = 0;
      prevCanvasY1 = -1;
    }
    const ox = Math.round(frame.x * dpi - size * 0.5),
      oy = Math.round(frame.y * dpi - size * 0.7);
    ctx.resetTransform();
    if (prevCanvasSize === size && prevCanvasY1 >= prevCanvasY0) {
      ctx.clearRect(0, prevCanvasY0, size, prevCanvasY1 - prevCanvasY0 + 1);
    } else {
      ctx.clearRect(0, 0, size, size);
    }
    ctx.save();
    ctx.setTransform(dpi, 0, 0, dpi, -ox, -oy);
    CatRig.draw(ctx, frame.pose, {
      x: frame.x,
      y: frame.y,
      scale: frame.scale,
      view: [0, 0, w / dpi, h / dpi],
    });
    ctx.restore();
    const grip = frame.grip;
    const ballBehind = grip && grip.y <= frame.y + 6 ? 1 : 0;
    return { frame, ox, oy, grip, ballBehind };
  }
  // 零拷贝共享内存通道：跳过全透明空行不写共享内存，仅对有效行位运算转 Premultiplied BGRA！
  function writeSharedPremul(size) {
    const img = ctx.getImageData(0, 0, size, size);
    const src = new Uint32Array(img.data.buffer);
    const dst = sharedU32;
    let minY = size,
      maxY = -1;
    for (let y = 0; y < size; y++) {
      const rowStart = y * size;
      const rowEnd = rowStart + size;
      let first = rowStart;
      while (first < rowEnd && src[first] === 0) first++;
      if (first === rowEnd) continue;
      if (y < minY) minY = y;
      maxY = y;
      if (first > rowStart) dst.fill(0, rowStart, first);
      for (let idx = first; idx < rowEnd; idx++) {
        const p = src[idx];
        if (p === 0) {
          dst[idx] = 0;
          continue;
        }
        const a = p >>> 24;
        if (a === 255) {
          dst[idx] = ((p & 0xff00ff00) | ((p & 0xff) << 16) | ((p >>> 16) & 0xff)) >>> 0;
        } else {
          const r = (((p & 255) * a + 127) / 255) | 0;
          const g = ((((p >>> 8) & 255) * a + 127) / 255) | 0;
          const b = ((((p >>> 16) & 255) * a + 127) / 255) | 0;
          dst[idx] = ((a << 24) | (r << 16) | (g << 8) | b) >>> 0;
        }
      }
    }
    prevCanvasY0 = maxY >= minY ? minY : 0;
    prevCanvasY1 = maxY;
    return maxY >= minY ? [minY, maxY] : [-1, -1];
  }
  if (window.chrome && window.chrome.webview) {
    window.chrome.webview.addEventListener("sharedbufferreceived", (e) => {
      sharedU32 = new Uint32Array(e.getBuffer());
    });
    window.chrome.webview.addEventListener("message", (e) => {
      const msg = e.data;
      if (msg === "init") {
        window.chrome.webview.postMessage(sharedU32 ? "ready" : "nobuf");
        return;
      }
      const p = msg.split("|");
      const dpi = +p[4],
        size = +p[6];
      const res = stepAndRender(
        +p[0],
        +p[1],
        +p[2],
        +p[3],
        dpi,
        +p[5],
        size,
        +p[7],
        +p[8],
        +p[9],
        +p[10],
        +p[11],
        +p[12],
        +p[13],
        +p[14],
        p[15] || "",
      );
      const [y0, y1] = writeSharedPremul(size);
      window.chrome.webview.postMessage(
        res.ox +
          "|" +
          res.oy +
          "|" +
          res.frame.state +
          "|" +
          hit +
          "|" +
          voice +
          "|" +
          (res.grip ? Math.round(res.grip.x * dpi - res.ox) : "") +
          "|" +
          (res.grip ? Math.round(res.grip.y * dpi - res.oy) : "") +
          "|" +
          res.ballBehind +
          "|" +
          y0 +
          "|" +
          y1,
      );
    });
  }
  window.paintCat = function (
    px,
    py,
    w,
    h,
    dpi,
    zoom,
    size,
    coat,
    press,
    wheel,
    reset,
    testTime,
    grab,
    busy,
    volume,
    demo,
  ) {
    const res = stepAndRender(
      px,
      py,
      w,
      h,
      dpi,
      zoom,
      size,
      coat,
      press,
      wheel,
      reset,
      testTime,
      grab,
      busy,
      volume,
      demo,
    );
    prevCanvasY0 = 0;
    prevCanvasY1 = size - 1;
    return [
      res.ox,
      res.oy,
      res.frame.state,
      hit,
      voice,
      res.grip ? Math.round(res.grip.x * dpi - res.ox) : "",
      res.grip ? Math.round(res.grip.y * dpi - res.oy) : "",
      res.ballBehind,
      image.toDataURL().split(",")[1],
    ].join("|");
  };
  return true;
})();
