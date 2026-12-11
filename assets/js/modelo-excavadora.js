// assets/js/modelo-excavadora.js
// Réplica 3D de la excavadora RC "970" (carrito físico del proyecto), hecha con grupos de Three.js.
//
// Unidades: 1 unidad = largo de oruga / 1.64 (misma escala que el gemelo anterior, así la cámara,
// la consola VR y los límites de la plataforma no cambian). Ejes locales del vehículo:
//   +Z = frente (lado del brazo)   +Y = arriba   +X = izquierda del operador (lado de la cabina)
//
// Jerarquía (nombres estables):
//   excavadora_970 (raíz, se mueve sobre el piso)
//   ├─ tren_inferior ─ chasis, oruga_izq, oruga_der (bandas, tacos, rueda motriz, rueda guía)
//   └─ plataforma (gira 360° sobre la tornamesa: MOTOR_IZQUIERDA / MOTOR_DERECHA)
//      ├─ carroceria, cofre, barandales, tanque, cabina (+ protector y foco indicador)
//      ├─ piston_pluma_izq / piston_pluma_der (plataforma → pluma)
//      └─ pluma = brazo principal (pivote en el pasador de la base: SUBIR_BRAZO / BAJAR_BRAZO)
//         ├─ piston_brazo (pluma → brazo secundario)
//         └─ brazo_secundario (pivote en el pasador de la punta de la pluma)
//            ├─ piston_cucharon + bieletas
//            └─ cucharon (pivote en el pasador de la punta del brazo secundario)
//
// Signos: ángulo de pluma positivo = sube. Las orugas avanzan con distancia positiva (tacos de abajo hacia atrás).
// Brazo secundario y cucharón tienen su propio pivote y límites, pero el carrito no tiene comando para
// moverlos por separado: se quedan en su pose inicial y sólo se mueven junto con la pluma.
import * as THREE from 'three';

// ------------------------------------------------------------------ medidas del modelo
const M = {
    // Tren inferior
    trackX: 0.53,        // centro de cada oruga
    trackW: 0.30,        // ancho de la banda
    trackR: 0.16,        // radio de los extremos
    trackCY: 0.18,       // altura del eje de ruedas
    trackZF: 0.66,       // eje de la rueda guía (frente)
    trackZR: -0.66,      // eje de la rueda motriz (atrás)
    bandT: 0.035,        // espesor de la banda de hule
    turretY: 0.40,       // altura de la tornamesa
    // Pluma (brazo principal)
    pieBoom: new THREE.Vector3(-0.05, 0.30, 0.44),  // pasador de la base, en la plataforma
    boomLen: 1.20,       // pasador base → pasador punta
    boomW: 0.15,
    // Brazo secundario y cucharón
    stickLen: 0.70,
    stickW: 0.10,
    bucketW: 0.27,
    // Pose inicial (rad)
    boomBase: 0.2,      // elevación de la cuerda de la pluma cuando armAngle = 0
    stickRel: 1.85,      // ángulo del brazo secundario respecto a la pluma (fijo)
    bucketRel: 0.25      // ángulo del cucharón respecto al brazo secundario (fijo)
};

// ------------------------------------------------------------------ materiales PBR
function crearMateriales() {
    const std = (color, roughness, metalness = 0, extra = {}) =>
        new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
    return {
        amarillo: std(0xf5b324, 0.4, 0.08),              // carrocería y brazos (aleación pintada)
        amarilloOsc: std(0xcf8f14, 0.5, 0.08),
        gris: std(0x8a9099, 0.5, 0.35),                   // cofre, protector, barandales, cucharón
        grisOsc: std(0x4a4f57, 0.6, 0.3),                 // chasis, tornamesa
        grisClaro: std(0xb7bcc3, 0.45, 0.4),              // rines y pasadores
        hule: std(0x17191d, 0.92, 0),                     // orugas
        huleTaco: std(0x22252a, 0.85, 0),
        marcoOruga: std(0x24272d, 0.7, 0.1),
        blanco: std(0xf3f3ef, 0.35, 0.05),                // cabina
        vidrio: std(0x10161d, 0.12, 0.6),                 // ventanas
        cromo: std(0xd5dbe2, 0.22, 0.85),                 // vástagos de pistón
        cilindro: std(0x23262b, 0.45, 0.5),               // camisas de pistón
        interiorCucharon: std(0x55595f, 0.7, 0.3),
        foco: std(0xff8a1c, 0.3, 0, { emissive: 0xff7a00, emissiveIntensity: 2.2, transparent: true, opacity: 0.92 })
    };
}

// ------------------------------------------------------------------ utilidades de geometría
const sombra = (mesh) => { mesh.castShadow = true; mesh.receiveShadow = true; return mesh; };

function caja(mat, sx, sy, sz, x = 0, y = 0, z = 0, nombre = '') {
    const m = sombra(new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat));
    m.position.set(x, y, z);
    if (nombre) m.name = nombre;
    return m;
}

// Cilindro con su eje en X (pasadores, rines)
function cilindroX(mat, r, largo, x = 0, y = 0, z = 0, seg = 20) {
    const g = new THREE.CylinderGeometry(r, r, largo, seg);
    g.rotateZ(Math.PI / 2);
    const m = sombra(new THREE.Mesh(g, mat));
    m.position.set(x, y, z);
    return m;
}

// Perfil lateral (z, y) extruido a lo ancho en X, centrado en xCentro
function perfilLateral(shape, ancho, mat, xCentro = 0, bisel = 0) {
    const g = new THREE.ExtrudeGeometry(shape, {
        depth: ancho - bisel * 2, bevelEnabled: bisel > 0, bevelSize: bisel, bevelThickness: bisel, bevelSegments: 2, curveSegments: 18
    });
    g.translate(0, 0, -(ancho - bisel * 2) / 2);
    g.rotateY(-Math.PI / 2);          // x del perfil → +Z, extrusión → X
    const m = sombra(new THREE.Mesh(g, mat));
    m.position.x = xCentro;
    return m;
}

// Huella vista desde arriba (x, z) extruida hacia arriba entre y0 e y1
function perfilPlanta(shape, y0, y1, mat) {
    const g = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false, curveSegments: 20 });
    g.rotateX(-Math.PI / 2);          // y del perfil → -Z, extrusión → +Y
    const m = sombra(new THREE.Mesh(g, mat));
    m.position.y = y0;
    return m;
}

// Rectángulo en planta (x, -z) con esquinas traseras redondeadas
function plantaRedondeada(x0, x1, zDel, zTras, rTras) {
    const s = new THREE.Shape();
    const yDel = -zDel, yTras = -zTras;   // en el perfil y = -z
    s.moveTo(x0, yDel);
    s.lineTo(x1, yDel);
    s.lineTo(x1, yTras - rTras);
    s.quadraticCurveTo(x1, yTras, x1 - rTras, yTras);
    s.lineTo(x0 + rTras, yTras);
    s.quadraticCurveTo(x0, yTras, x0, yTras - rTras);
    s.lineTo(x0, yDel);
    return s;
}

// Contorno de estadio (oruga) en el plano lateral (z, y)
function estadio(r, cy, zA, zB, invertir = false) {
    const pts = [];
    const n = 18;
    for (let i = 0; i <= n; i++) {              // extremo delantero (zB)
        const a = -Math.PI / 2 + (Math.PI * i) / n;
        pts.push(new THREE.Vector2(zB + r * Math.cos(a), cy + r * Math.sin(a)));
    }
    for (let i = 0; i <= n; i++) {              // extremo trasero (zA)
        const a = Math.PI / 2 + (Math.PI * i) / n;
        pts.push(new THREE.Vector2(zA + r * Math.cos(a), cy + r * Math.sin(a)));
    }
    if (invertir) pts.reverse();
    return pts;
}

// Pieza alargada con línea central curva (bezier cuadrática) y espesor variable
function perfilCurvo(p0, c, p1, grosor, t0 = 0, t1 = 1, pasos = 28) {
    const curva = new THREE.QuadraticBezierCurve(p0, c, p1);
    const sup = [], inf = [];
    for (let i = 0; i <= pasos; i++) {
        const t = t0 + ((t1 - t0) * i) / pasos;
        const p = curva.getPoint(t);
        const tg = curva.getTangent(t);
        const n = new THREE.Vector2(-tg.y, tg.x);
        const h = grosor(t);
        sup.push(new THREE.Vector2(p.x + n.x * h, p.y + n.y * h));
        inf.push(new THREE.Vector2(p.x - n.x * h, p.y - n.y * h));
    }
    return { shape: new THREE.Shape([...sup, ...inf.reverse()]), curva };
}

// ------------------------------------------------------------------ pistones
// Camisa anclada en el grupo "padre" (punto A) y vástago que llega al punto B de otro grupo.
class Piston {
    constructor(nombre, padre, puntoA, grupoB, puntoB, mats, radio, largoCamisa, largoVastago) {
        this.padre = padre;
        this.A = puntoA.clone();
        this.grupoB = grupoB;
        this.B = puntoB.clone();
        this.grupo = new THREE.Group();
        this.grupo.name = nombre;
        padre.add(this.grupo);

        const gCam = new THREE.CylinderGeometry(radio, radio, largoCamisa, 16);
        gCam.rotateX(Math.PI / 2);
        gCam.translate(0, 0, largoCamisa / 2);
        this.camisa = sombra(new THREE.Mesh(gCam, mats.cilindro));
        this.camisa.name = `${nombre}_camisa`;
        this.grupo.add(this.camisa);

        const gVas = new THREE.CylinderGeometry(radio * 0.48, radio * 0.48, largoVastago, 12);
        gVas.rotateX(Math.PI / 2);
        gVas.translate(0, 0, -largoVastago / 2);
        this.vastago = sombra(new THREE.Mesh(gVas, mats.cromo));
        this.vastago.name = `${nombre}_vastago`;
        this.grupo.add(this.vastago);

        // Ojos (rótulas) en ambos anclajes
        const ojo = new THREE.CylinderGeometry(radio * 0.95, radio * 0.95, radio * 1.6, 14);
        ojo.rotateZ(Math.PI / 2);
        this.grupo.add(sombra(new THREE.Mesh(ojo, mats.grisClaro)));
        this.ojoB = sombra(new THREE.Mesh(ojo, mats.grisClaro));
        this.grupo.add(this.ojoB);

        this.largoCamisa = largoCamisa;
        this.largoVastago = largoVastago;
        this._w = new THREE.Vector3();
        this._eje = new THREE.Vector3(0, 0, 1);
    }

    ajustarLargos(camisa, vastago) {
        this.camisa.scale.z = camisa / this.largoCamisa;
        this.vastago.scale.z = vastago / this.largoVastago;
        this.largoCamisa = camisa;
        this.largoVastago = vastago;
        this.camisa.geometry.computeBoundingSphere();
    }

    actualizar() {
        const b = this._w.copy(this.B);
        this.grupoB.localToWorld(b);
        this.padre.worldToLocal(b);
        const dir = b.clone().sub(this.A);
        const d = dir.length();
        this.longitud = d;
        dir.normalize();
        this.grupo.position.copy(this.A);
        this.grupo.quaternion.setFromUnitVectors(this._eje, dir);
        // Ojos con su eje paralelo a X del padre (los pasadores son transversales)
        this.vastago.position.set(0, 0, d);
        this.ojoB.position.set(0, 0, d);
        return d;
    }
}

// Barra rígida entre dos puntos del mismo grupo (bieletas)
function barra(mat, a, b, grosor, ancho) {
    const d = a.distanceTo(b);
    const m = caja(mat, ancho, grosor, d);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), b.clone().sub(a).normalize());
    return m;
}

// ------------------------------------------------------------------ construcción
export function crearExcavadora970() {
    const mat = crearMateriales();
    const raiz = new THREE.Group();
    raiz.name = 'excavadora_970';

    // ================= TREN INFERIOR =================
    const tren = new THREE.Group();
    tren.name = 'tren_inferior';
    raiz.add(tren);

    const chasis = new THREE.Group();
    chasis.name = 'chasis';
    tren.add(chasis);
    chasis.add(caja(mat.grisOsc, 0.78, 0.18, 1.0, 0, 0.22, 0, 'bastidor_central'));
    chasis.add(caja(mat.grisOsc, 0.78, 0.06, 0.22, 0, 0.18, 0.42, 'travesano_delantero'));
    chasis.add(caja(mat.grisOsc, 0.78, 0.06, 0.22, 0, 0.18, -0.42, 'travesano_trasero'));
    const tornamesa = sombra(new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.38, 0.08, 40), mat.grisOsc));
    tornamesa.position.y = 0.36;
    tornamesa.name = 'tornamesa';
    chasis.add(tornamesa);

    const ruedas = [];
    const orugas = {};
    const { trackR: R, trackCY: CY, trackZF: ZF, trackZR: ZR, trackW: TW, bandT } = M;
    const recto = ZF - ZR;
    const perimetro = 2 * recto + 2 * Math.PI * R;

    ['izq', 'der'].forEach((lado) => {
        const sx = lado === 'izq' ? 1 : -1;
        const xc = sx * M.trackX;
        const g = new THREE.Group();
        g.name = `oruga_${lado}`;
        tren.add(g);

        // Banda de hule (estadio hueco)
        const forma = new THREE.Shape(estadio(R, CY, ZR, ZF));
        forma.holes.push(new THREE.Path(estadio(R - bandT, CY, ZR, ZF, true)));
        const banda = perfilLateral(forma, TW, mat.hule, xc);
        banda.name = `oruga_${lado}_banda`;
        g.add(banda);

        // Marco lateral con 4 recuadros en relieve
        const marco = perfilLateral(new THREE.Shape(estadio(R - bandT - 0.012, CY, ZR, ZF)), TW - 0.07, mat.marcoOruga, xc);
        marco.name = `oruga_${lado}_marco`;
        g.add(marco);
        const caraX = xc + sx * ((TW - 0.07) / 2 + 0.006);
        [-0.38, -0.12, 0.14, 0.40].forEach((z) => {
            g.add(caja(mat.hule, 0.014, 0.135, 0.2, caraX, CY - 0.005, z));
            g.add(caja(mat.marcoOruga, 0.016, 0.095, 0.155, caraX + sx * 0.002, CY - 0.005, z));
        });

        // Rueda motriz (atrás, dentada) y rueda guía (frente)
        const motriz = new THREE.Group();
        motriz.position.set(xc, CY, ZR);
        motriz.name = `oruga_${lado}_rueda_motriz`;
        motriz.add(cilindroX(mat.grisClaro, R - bandT - 0.01, TW - 0.04, 0, 0, 0, 28));
        motriz.add(cilindroX(mat.grisOsc, 0.07, TW + 0.004, 0, 0, 0, 20));
        motriz.add(cilindroX(mat.grisClaro, 0.035, TW + 0.02, 0, 0, 0, 14));
        for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2;
            const diente = caja(mat.grisOsc, TW + 0.006, 0.03, 0.03, 0, Math.cos(a) * 0.095, Math.sin(a) * 0.095);
            diente.rotation.x = a;
            motriz.add(diente);
        }
        g.add(motriz);
        ruedas.push({ obj: motriz, radio: R, lado });

        const guia = new THREE.Group();
        guia.position.set(xc, CY, ZF);
        guia.name = `oruga_${lado}_rueda_guia`;
        guia.add(cilindroX(mat.grisClaro, 0.085, TW + 0.004, 0, 0, 0, 24));
        guia.add(cilindroX(mat.grisOsc, 0.045, TW + 0.012, 0, 0, 0, 16));
        for (let i = 0; i < 4; i++) {
            const a = (i / 4) * Math.PI * 2;
            const rayo = caja(mat.grisOsc, TW + 0.008, 0.02, 0.12);
            rayo.rotation.x = a;
            guia.add(rayo);
        }
        g.add(guia);
        ruedas.push({ obj: guia, radio: R, lado });

        // Tacos (zapatas) que recorren el perímetro
        const nTacos = Math.round(perimetro / 0.105);
        const tacos = new THREE.InstancedMesh(new THREE.BoxGeometry(TW, 0.026, 0.06), mat.huleTaco, nTacos);
        tacos.name = `oruga_${lado}_tacos`;
        tacos.castShadow = true;
        tacos.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        g.add(tacos);

        orugas[lado] = { grupo: g, tacos, n: nTacos, xc, offset: 0 };
    });

    const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
    const rTaco = R + 0.006;
    function colocarTacos(o) {
        const paso = perimetro / o.n;
        for (let i = 0; i < o.n; i++) {
            let s = (o.offset + i * paso) % perimetro;
            if (s < 0) s += perimetro;
            let z, y, ang;
            if (s < recto) {                               // arriba: de atrás hacia adelante
                z = ZR + s; y = CY + rTaco; ang = 0;
            } else if (s < recto + Math.PI * R) {          // frente: baja
                ang = (s - recto) / R;
                z = ZF + rTaco * Math.sin(ang); y = CY + rTaco * Math.cos(ang);
            } else if (s < 2 * recto + Math.PI * R) {      // abajo: de adelante hacia atrás
                z = ZF - (s - recto - Math.PI * R); y = CY - rTaco; ang = Math.PI;
            } else {                                       // atrás: sube
                ang = Math.PI + (s - 2 * recto - Math.PI * R) / R;
                z = ZR + rTaco * Math.sin(ang); y = CY + rTaco * Math.cos(ang);
            }
            _p.set(o.xc, y, z);
            _q.setFromEuler(_e.set(ang, 0, 0));
            o.tacos.setMatrixAt(i, _m4.compose(_p, _q, _s));
        }
        o.tacos.instanceMatrix.needsUpdate = true;
    }
    colocarTacos(orugas.izq);
    colocarTacos(orugas.der);

    // ================= PLATAFORMA GIRATORIA =================
    const plataforma = new THREE.Group();
    plataforma.name = 'plataforma';
    plataforma.position.y = M.turretY;
    raiz.add(plataforma);

    plataforma.add(caja(mat.grisOsc, 1.2, 0.04, 1.22, 0, -0.02, -0.12, 'base_plataforma'));
    plataforma.add(caja(mat.amarillo, 1.24, 0.09, 1.22, 0, 0.045, -0.12, 'cubierta'));

    // Carrocería del motor con contrapeso trasero redondeado
    const carroceria = perfilPlanta(plantaRedondeada(-0.6, 0.6, -0.04, -0.86, 0.3), 0.09, 0.4, mat.amarillo);
    carroceria.name = 'carroceria';
    plataforma.add(carroceria);
    const franja = perfilPlanta(plantaRedondeada(-0.607, 0.607, -0.05, -0.867, 0.3), 0.19, 0.23, mat.gris);
    franja.name = 'franja_lateral';
    plataforma.add(franja);
    const zocalo = perfilPlanta(plantaRedondeada(-0.605, 0.605, -0.05, -0.865, 0.3), 0.09, 0.12, mat.amarilloOsc);
    plataforma.add(zocalo);

    // Cofre gris con bloque de ventilas
    const cofre = perfilPlanta(plantaRedondeada(-0.55, 0.55, -0.08, -0.81, 0.26), 0.4, 0.44, mat.gris);
    cofre.name = 'cofre';
    plataforma.add(cofre);
    plataforma.add(caja(mat.gris, 0.58, 0.07, 0.34, -0.06, 0.475, -0.44, 'caja_ventilas'));
    for (let i = 0; i < 5; i++) plataforma.add(caja(mat.grisOsc, 0.5, 0.008, 0.025, -0.06, 0.512, -0.57 + i * 0.065));
    plataforma.add(caja(mat.gris, 0.2, 0.05, 0.16, 0.28, 0.465, -0.2, 'tapa_motor'));

    // Ranuras verticales de los paneles laterales
    [-0.2, -0.33, -0.46].forEach((z) => {
        [0.603, -0.603].forEach((x) => plataforma.add(caja(mat.amarilloOsc, 0.008, 0.24, 0.012, x, 0.28, z)));
    });

    // Barandales sobre el cofre (ambos lados)
    [0.52, -0.52].forEach((x) => {
        const postes = [-0.72, -0.52, -0.32, -0.12];
        postes.forEach((z) => {
            const p = sombra(new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.08, 8), mat.gris));
            p.position.set(x, 0.48, z);
            plataforma.add(p);
        });
        const riel = sombra(new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.62, 8), mat.gris));
        riel.rotation.x = Math.PI / 2;
        riel.position.set(x, 0.52, -0.42);
        riel.name = 'barandal';
        plataforma.add(riel);
    });

    // Tanque / caja de herramientas (lado derecho, junto a la pluma)
    plataforma.add(caja(mat.amarillo, 0.4, 0.25, 0.46, -0.4, 0.215, 0.2, 'tanque'));
    plataforma.add(caja(mat.gris, 0.4, 0.02, 0.46, -0.4, 0.35, 0.2));
    plataforma.add(caja(mat.amarilloOsc, 0.405, 0.01, 0.01, -0.4, 0.24, 0.43));

    // Base de la pluma: dos orejas a los lados del pasador
    const pie = M.pieBoom;
    [1, -1].forEach((s) => {
        const oreja = new THREE.Shape();
        oreja.moveTo(0.27, 0.09);
        oreja.lineTo(0.56, 0.09);
        oreja.lineTo(0.52, 0.31);
        oreja.quadraticCurveTo(0.44, 0.39, 0.36, 0.31);
        oreja.lineTo(0.27, 0.22);
        oreja.lineTo(0.27, 0.09);
        plataforma.add(perfilLateral(oreja, 0.025, mat.amarillo, pie.x + s * (M.boomW / 2 + 0.017)));
    });
    plataforma.add(cilindroX(mat.grisClaro, 0.032, M.boomW + 0.09, pie.x, pie.y, pie.z));
    // Soporte de los pistones de la pluma
    plataforma.add(caja(mat.grisOsc, 0.2, 0.08, 0.14, pie.x, 0.11, 0.58, 'soporte_pistones'));

    // ================= CABINA =================
    const cabina = new THREE.Group();
    cabina.name = 'cabina';
    plataforma.add(cabina);
    const cab = { x0: 0.15, x1: 0.6, z0: -0.04, z1: 0.46, y0: 0.09, y1: 0.49 };
    const perfilCab = new THREE.Shape();
    perfilCab.moveTo(cab.z0, cab.y0);
    perfilCab.lineTo(cab.z1, cab.y0);
    perfilCab.lineTo(cab.z1, cab.y1 - 0.05);
    perfilCab.quadraticCurveTo(cab.z1, cab.y1, cab.z1 - 0.05, cab.y1);
    perfilCab.lineTo(cab.z0 + 0.04, cab.y1);
    perfilCab.quadraticCurveTo(cab.z0, cab.y1, cab.z0, cab.y1 - 0.04);
    perfilCab.lineTo(cab.z0, cab.y0);
    const cuerpoCab = perfilLateral(perfilCab, cab.x1 - cab.x0, mat.blanco, (cab.x0 + cab.x1) / 2, 0.012);
    cuerpoCab.name = 'cabina_cuerpo';
    cabina.add(cuerpoCab);

    // Ventanas (vidrio oscuro)
    const vidrio = (sx, sy, sz, x, y, z, n) => { const v = caja(mat.vidrio, sx, sy, sz, x, y, z, n); v.castShadow = false; return v; };
    cabina.add(vidrio(0.37, 0.19, 0.01, 0.375, 0.36, cab.z1 + 0.003, 'ventana_frontal'));
    cabina.add(vidrio(0.01, 0.15, 0.2, cab.x1 + 0.003, 0.38, 0.31, 'ventana_lateral'));
    cabina.add(vidrio(0.01, 0.26, 0.14, cab.x1 + 0.003, 0.32, 0.09, 'ventana_puerta'));
    cabina.add(vidrio(0.01, 0.15, 0.34, cab.x0 - 0.003, 0.38, 0.21, 'ventana_interior'));
    cabina.add(caja(mat.grisOsc, 0.012, 0.01, 0.48, cab.x1 + 0.004, 0.17, 0.21));   // moldura inferior
    cabina.add(caja(mat.grisOsc, 0.012, 0.012, 0.035, cab.x1 + 0.006, 0.25, 0.135));   // manija

    // Protector frontal de barras
    const zp = cab.z1 + 0.045;
    [cab.x0 + 0.02, cab.x1 - 0.02].forEach((x) => cabina.add(caja(mat.gris, 0.03, 0.34, 0.03, x, 0.27, zp)));
    cabina.add(caja(mat.gris, 0.45, 0.03, 0.03, 0.375, 0.43, zp, 'protector_superior'));
    cabina.add(caja(mat.gris, 0.45, 0.022, 0.022, 0.375, 0.2, zp));
    for (let i = 1; i <= 5; i++) {
        const x = cab.x0 + 0.02 + (i * (cab.x1 - cab.x0 - 0.04)) / 6;
        cabina.add(caja(mat.gris, 0.018, 0.31, 0.018, x, 0.275, zp));
    }
    [cab.x0 + 0.02, cab.x1 - 0.02].forEach((x) => {
        cabina.add(caja(mat.gris, 0.025, 0.025, 0.05, x, 0.43, cab.z1 + 0.02));
        cabina.add(caja(mat.gris, 0.025, 0.025, 0.05, x, 0.14, cab.z1 + 0.02));
    });

    // Foco indicador en el techo (responde a LUZ)
    const baseFoco = sombra(new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.025, 18), mat.grisOsc));
    baseFoco.position.set(0.5, cab.y1 + 0.012, 0.33);
    cabina.add(baseFoco);
    const domo = new THREE.Mesh(new THREE.SphereGeometry(0.036, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat.foco);
    domo.scale.y = 1.25;
    domo.position.set(0.5, cab.y1 + 0.024, 0.33);
    domo.name = 'foco_indicador';
    cabina.add(domo);
    const luzFoco = new THREE.PointLight(0xff8a1c, 0.35, 0.9, 2);
    luzFoco.position.set(0.5, cab.y1 + 0.09, 0.33);
    cabina.add(luzFoco);

    // ================= PLUMA (brazo principal) =================
    const pluma = new THREE.Group();
    pluma.name = 'brazo_principal';
    pluma.position.copy(pie);
    plataforma.add(pluma);

    const P0 = new THREE.Vector2(0, 0), PC = new THREE.Vector2(0.36, 0.76), P1 = new THREE.Vector2(M.boomLen, 0);
    const grosorPluma = (t) => (t < 0.5 ? 0.085 + 0.07 * t : 0.12 - 0.12 * (t - 0.5));
    const cuerpoPluma = perfilCurvo(P0, PC, P1, grosorPluma, 0, 0.9);
    const mPluma = perfilLateral(cuerpoPluma.shape, M.boomW, mat.amarillo, 0, 0.01);
    mPluma.name = 'brazo_principal_cuerpo';
    pluma.add(mPluma);
    // Punta en horquilla (dos placas) que abraza al brazo secundario
    const puntaPluma = perfilCurvo(P0, PC, P1, (t) => grosorPluma(t) * 1.05, 0.86, 1.0, 8).shape;
    [1, -1].forEach((s) => pluma.add(perfilLateral(puntaPluma, 0.022, mat.amarillo, s * (M.stickW / 2 + 0.013))));
    pluma.add(cilindroX(mat.amarillo, 0.07, M.boomW, 0, 0, 0, 24));                      // buje de la base
    pluma.add(cilindroX(mat.grisClaro, 0.03, M.stickW + 0.08, 0, 0, M.boomLen));        // pasador de la punta
    pluma.add(cilindroX(mat.amarillo, 0.058, M.stickW + 0.05, 0, 0, M.boomLen, 20));
    // Orejas de los pistones (abajo) y del pistón del brazo (arriba)
    const curvaPluma = cuerpoPluma.curva;
    const puntoEn = (t, lado) => {
        const p = curvaPluma.getPoint(t), tg = curvaPluma.getTangent(t);
        const h = grosorPluma(t) * lado;
        return new THREE.Vector3(0, p.y + tg.x * h, p.x - tg.y * h);
    };
    const anclaPistonPluma = puntoEn(0.42, -1).add(new THREE.Vector3(0, -0.035, 0));
    pluma.add(cilindroX(mat.grisClaro, 0.024, M.boomW + 0.12, 0, anclaPistonPluma.y, anclaPistonPluma.z));
    const anclaBrazoEnPluma = puntoEn(0.38, 1).add(new THREE.Vector3(0, 0.04, 0));
    pluma.add(caja(mat.amarillo, 0.07, 0.06, 0.09, 0, anclaBrazoEnPluma.y - 0.02, anclaBrazoEnPluma.z));
    pluma.add(cilindroX(mat.grisClaro, 0.02, 0.1, 0, anclaBrazoEnPluma.y, anclaBrazoEnPluma.z));

    // ================= BRAZO SECUNDARIO =================
    const brazo = new THREE.Group();
    brazo.name = 'brazo_secundario';
    brazo.position.set(0, 0, M.boomLen);
    pluma.add(brazo);
    const Ls = M.stickLen;
    const perfilBrazo = new THREE.Shape();
    perfilBrazo.moveTo(-0.2, -0.02);
    perfilBrazo.lineTo(-0.2, 0.07);
    perfilBrazo.quadraticCurveTo(-0.12, 0.11, 0.05, 0.085);
    perfilBrazo.lineTo(Ls, 0.05);
    perfilBrazo.lineTo(Ls + 0.02, 0.0);
    perfilBrazo.lineTo(Ls, -0.045);
    perfilBrazo.lineTo(0.12, -0.075);
    perfilBrazo.quadraticCurveTo(0.0, -0.08, -0.08, -0.06);
    perfilBrazo.lineTo(-0.2, -0.02);
    const mBrazo = perfilLateral(perfilBrazo, M.stickW, mat.amarillo, 0, 0.008);
    mBrazo.name = 'brazo_secundario_cuerpo';
    brazo.add(mBrazo);
    brazo.add(cilindroX(mat.grisClaro, 0.024, M.stickW + 0.03, 0, 0.02, -0.17));        // oreja del pistón del brazo
    brazo.add(cilindroX(mat.grisClaro, 0.026, M.bucketW + 0.03, 0, 0, Ls));            // pasador del cucharón

    // ================= CUCHARÓN =================
    const cucharon = new THREE.Group();
    cucharon.name = 'cucharon';
    cucharon.position.set(0, 0, Ls);
    brazo.add(cucharon);
    // Perfil: +z sigue la dirección del brazo; +y hacia el lado exterior (lomo). Abre hacia -y.
    const lomo = [
        [-0.03, 0.035], [0.03, 0.1], [0.12, 0.135], [0.22, 0.12], [0.3, 0.07],
        [0.345, -0.01], [0.35, -0.09], [0.32, -0.175]
    ];
    const formaCuch = new THREE.Shape();
    formaCuch.moveTo(lomo[0][0], lomo[0][1]);
    lomo.slice(1).forEach(([z, y]) => formaCuch.lineTo(z, y));
    formaCuch.lineTo(0.27, -0.19);
    formaCuch.lineTo(0.03, -0.07);
    formaCuch.lineTo(-0.04, -0.02);
    formaCuch.lineTo(lomo[0][0], lomo[0][1]);
    const mCuch = perfilLateral(formaCuch, M.bucketW, mat.gris, 0, 0.008);
    mCuch.name = 'cucharon_cuerpo';
    cucharon.add(mCuch);
    // Interior oscuro de la boca
    const boca = caja(mat.interiorCucharon, M.bucketW - 0.03, 0.006, 0.27, 0, 0, 0);
    boca.position.set(0, -0.128, 0.15);
    boca.rotation.x = Math.atan2(-0.19 + 0.07, 0.27 - 0.03) * -1;
    boca.castShadow = false;
    cucharon.add(boca);
    // Dientes (siguen la dirección del filo)
    const dirDiente = new THREE.Vector3(0, -0.11, -0.045).normalize();
    for (let i = 0; i < 4; i++) {
        const x = -M.bucketW / 2 + 0.035 + (i * (M.bucketW - 0.07)) / 3;
        const diente = sombra(new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.07, 4), mat.gris));
        diente.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dirDiente);
        diente.position.set(x, -0.2, 0.312);
        diente.name = `cucharon_diente_${i + 1}`;
        cucharon.add(diente);
    }
    // Orejas del cucharón (abrazan al brazo)
    [1, -1].forEach((s) => cucharon.add(caja(mat.gris, 0.018, 0.16, 0.12, s * (M.stickW / 2 + 0.012), 0.04, 0.0)));
    const pinBielaCuch = new THREE.Vector3(0, 0.1, 0.04);
    cucharon.add(cilindroX(mat.grisClaro, 0.02, M.stickW + 0.06, 0, pinBielaCuch.y, pinBielaCuch.z));

    // ================= POSE INICIAL Y BIELETAS =================
    brazo.rotation.x = M.stickRel;
    cucharon.rotation.x = M.bucketRel;
    pluma.rotation.x = -(M.boomBase + 0.35);
    raiz.updateMatrixWorld(true);

    // Bieletas: brazo (punto fijo) → nudo J → cucharón. Son rígidas porque el cucharón no se mueve solo.
    const nudoJ = new THREE.Vector3(0, 0.135, Ls - 0.1);
    const pinBielaEnBrazo = pinBielaCuch.clone();
    cucharon.localToWorld(pinBielaEnBrazo); brazo.worldToLocal(pinBielaEnBrazo);
    const apoyoBiela = new THREE.Vector3(0, 0.05, Ls - 0.15);
    [1, -1].forEach((s) => {
        const off = new THREE.Vector3(s * (M.stickW / 2 + 0.012), 0, 0);
        brazo.add(barra(mat.gris, apoyoBiela.clone().add(off), nudoJ.clone().add(off), 0.028, 0.014));
        brazo.add(barra(mat.gris, nudoJ.clone().add(off), pinBielaEnBrazo.clone().add(off), 0.03, 0.014));
    });
    brazo.add(cilindroX(mat.grisClaro, 0.02, M.stickW + 0.06, 0, nudoJ.y, nudoJ.z));
    brazo.add(cilindroX(mat.grisClaro, 0.018, M.stickW + 0.05, 0, apoyoBiela.y, apoyoBiela.z));

    // ================= PISTONES =================
    const pistones = [];
    // Pluma: dos pistones (plataforma → panza de la pluma)
    [1, -1].forEach((s) => {
        const A = new THREE.Vector3(pie.x + s * 0.048, 0.13, 0.6);
        const B = anclaPistonPluma.clone().add(new THREE.Vector3(s * 0.048, 0, 0));
        pistones.push({ p: new Piston(`piston_pluma_${s > 0 ? 'izq' : 'der'}`, plataforma, A, pluma, B, mat, 0.026, 0.3, 0.42), mov: true });
    });
    // Brazo secundario: pluma (arriba) → cola del brazo
    pistones.push({ p: new Piston('piston_brazo', pluma, anclaBrazoEnPluma, brazo, new THREE.Vector3(0, 0.02, -0.17), mat, 0.024, 0.42, 0.4), mov: false });
    // Cucharón: lomo del brazo → nudo de bieletas
    pistones.push({ p: new Piston('piston_cucharon', brazo, new THREE.Vector3(0, 0.11, -0.05), brazo, nudoJ, mat, 0.02, 0.36, 0.36), mov: false });
    brazo.add(caja(mat.amarillo, 0.06, 0.05, 0.07, 0, 0.09, -0.05));
    pistones.forEach(({ p, mov }) => {
        const d = p.actualizar();
        if (!mov) p.ajustarLargos(d * 0.58, d * 0.5);
    });

    // ================= API =================
    const _caja = new THREE.Box3();
    const modelo = {
        raiz, tren, chasis, plataforma, cabina, pluma, brazo, cucharon, pistones,
        ruedas: ruedas.map((r) => r.obj),
        materialFoco: mat.foco,
        luzFoco,
        medidas: M,
        limitesPluma: { min: -0.35, max: 0.95 },

        // armAngle: 0 = pose base; positivo = sube (misma convención que el gemelo anterior)
        setPluma(armAngle) {
            pluma.rotation.x = -(M.boomBase + armAngle);
            pluma.updateMatrixWorld(true);
            pistones.forEach(({ p, mov }) => { if (mov) p.actualizar(); });
        },

        // Distancia recorrida por cada banda (positivo = avanza). Las ruedas giran en proporción.
        avanzarOrugas(dIzq, dDer) {
            orugas.izq.offset = (orugas.izq.offset + dIzq) % perimetro;
            orugas.der.offset = (orugas.der.offset + dDer) % perimetro;
            colocarTacos(orugas.izq);
            colocarTacos(orugas.der);
            ruedas.forEach((r) => {
                const d = r.lado === 'izq' ? dIzq : dDer;
                r.obj.rotation.x = (r.obj.rotation.x + d / r.radio) % (Math.PI * 2);
            });
        },

        setFoco(encendido) {
            mat.foco.emissiveIntensity = encendido ? 2.2 : 0.0;
            mat.foco.color.setHex(encendido ? 0xff8a1c : 0x7a4a1c);
            luzFoco.visible = encendido;
        },

        // Punto más bajo de brazo secundario + cucharón (para no atravesar el piso)
        alturaMinimaHerramienta() {
            raiz.updateMatrixWorld(true);
            _caja.makeEmpty();
            _caja.expandByObject(cucharon);
            _caja.expandByObject(brazo);
            return _caja.min.y - raiz.position.y;
        },

        separacionOrugas: 2 * M.trackX
    };

    // Límite inferior de la pluma: el cucharón no debe atravesar el piso (búsqueda sobre la geometría real)
    const guardado = raiz.position.clone();
    raiz.position.set(0, 0, 0);
    let min = modelo.limitesPluma.min;
    for (let a = -0.6; a <= 0.95; a += 0.01) {
        modelo.setPluma(a);
        if (modelo.alturaMinimaHerramienta() >= 0.012) { min = Math.max(min, a); break; }
    }
    modelo.limitesPluma.min = Number(min.toFixed(2));

    // Largo de camisa y vástago de los pistones de la pluma según su recorrido real (sin separarse ni salirse)
    let lMin = Infinity, lMax = 0;
    for (let a = modelo.limitesPluma.min; a <= modelo.limitesPluma.max + 1e-6; a += 0.02) {
        modelo.setPluma(a);
        const l = pistones[0].p.longitud;
        lMin = Math.min(lMin, l); lMax = Math.max(lMax, l);
    }
    pistones.filter((x) => x.mov).forEach(({ p }) => p.ajustarLargos(lMin * 0.9, lMin * 0.92));
    modelo.recorridoPistonPluma = { min: lMin, max: lMax, solape: lMin * 1.82 - lMax };
    raiz.position.copy(guardado);
    modelo.setPluma(0.35);
    modelo.setFoco(true);

    return modelo;
}
