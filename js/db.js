
const worker = new Worker(
    new URL("./db-worker.js", import.meta.url),
    { type: "module" }
);

let siguienteId = 1;
const solicitudesPendientes = new Map();

const operacionesQueSincronizan = [
    "agregar",
    "modificar",
    "eliminar",
    "restaurar",
    "migrar"
];

worker.addEventListener("message", evento => {
    const { id, correcto, resultado, error } = evento.data;

    const solicitud = solicitudesPendientes.get(id);

    if (!solicitud) return;

    solicitudesPendientes.delete(id);

    if (correcto) {
        solicitud.resolve(resultado);

        if (operacionesQueSincronizan.includes(solicitud.accion)) {
            window.dispatchEvent(
                new CustomEvent("sgg:sqlite-write", {
                    detail: {
                        accion: solicitud.accion
                    }
                })
            );
        }

    } else {
        solicitud.reject(
            new Error(error || "Error al ejecutar SQLite.")
        );
    }
});

worker.addEventListener("error", evento => {
    const error = new Error(
        evento.message || "No se pudo comunicar con SQLite."
    );

    solicitudesPendientes.forEach(solicitud => {
        solicitud.reject(error);
    });

    solicitudesPendientes.clear();
});

function enviarOperacion(accion, datos = {}) {
    return new Promise((resolve, reject) => {
        const id = siguienteId++;

        solicitudesPendientes.set(id, {
            resolve,
            reject,
            accion
        });

        try {
            worker.postMessage({
                id,
                accion,
                datos
            });

        } catch (error) {
            solicitudesPendientes.delete(id);
            reject(error);
        }
    });
}

export function iniciarBaseDatos() {
    return enviarOperacion("iniciar");
}

export function listarMovimientos(usuario) {
    return enviarOperacion("listar", { usuario });
}

export function agregarMovimiento(movimiento) {
    return enviarOperacion("agregar", movimiento);
}

export function modificarMovimiento(movimiento) {
    return enviarOperacion("modificar", movimiento);
}

export function eliminarMovimiento(id, usuario) {
    return enviarOperacion("eliminar", {
        id,
        usuario,
        fecha_eliminacion: new Date().toISOString()
    });
}

export function restaurarMovimiento(id, usuario) {
    return enviarOperacion("restaurar", {
        id,
        usuario
    });
}

export function migrarMovimientos(usuario, movimientos) {
    return enviarOperacion("migrar", {
        usuario,
        movimientos
    });
}

export function mezclarMovimientosNube(usuario, movimientos) {
    return enviarOperacion("mezclarNube", {
        usuario,
        movimientos
    });
}
