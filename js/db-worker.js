
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";

let db;
let inicializacion;

function ahora() {
    return new Date().toISOString();
}

async function iniciar() {
    if (db) return db;

    if (!inicializacion) {
        inicializacion = (async () => {
            const sqlite3 = await sqlite3InitModule();

            if (!sqlite3.oo1.OpfsDb) {
                throw new Error("OPFS no está disponible para SQLite.");
            }

            db = new sqlite3.oo1.OpfsDb("/sgg.sqlite3");

            db.exec(`
                CREATE TABLE IF NOT EXISTS movimientos (
                    id TEXT PRIMARY KEY,
                    usuario TEXT NOT NULL,
                    tipo TEXT NOT NULL,
                    concepto TEXT NOT NULL,
                    monto REAL NOT NULL,
                    categoria TEXT NOT NULL,
                    fecha TEXT NOT NULL,
                    comprobante TEXT DEFAULT '',
                    eliminado INTEGER DEFAULT 0,
                    fecha_eliminacion TEXT,
                    updated_at TEXT
                );

                CREATE INDEX IF NOT EXISTS indice_usuario
                ON movimientos(usuario);
            `);

            // Agregar la columna a las bases existentes.
            try {
                db.exec(
                    "ALTER TABLE movimientos ADD COLUMN updated_at TEXT"
                );
            } catch (error) {
                if (!error.message.toLowerCase().includes("duplicate column")) {
                    throw error;
                }
            }

            // Asignar una fecha a los movimientos anteriores.
            db.exec(`
                UPDATE movimientos
                SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                WHERE updated_at IS NULL OR updated_at = '';
            `);

            return db;
        })();
    }

    return inicializacion;
}

// ========================================
// CONSULTAR MOVIMIENTOS
// ========================================

function listar(usuario) {
    return db.selectObjects(
        `SELECT * FROM movimientos
         WHERE usuario = ?
         ORDER BY rowid ASC`,
        [usuario]
    );
}

// ========================================
// AGREGAR MOVIMIENTO
// ========================================

function agregar(datos) {
    db.exec(
        `INSERT INTO movimientos
        (id, usuario, tipo, concepto, monto, categoria, fecha,
         comprobante, eliminado, fecha_eliminacion, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)`,
        {
            bind: [
                datos.id,
                datos.usuario,
                datos.tipo,
                datos.concepto,
                datos.monto,
                datos.categoria,
                datos.fecha,
                datos.comprobante || "",
                ahora()
            ]
        }
    );

    return true;
}

// ========================================
// MODIFICAR MOVIMIENTO
// ========================================

function modificar(datos) {
    db.exec(
        `UPDATE movimientos
         SET tipo = ?,
             concepto = ?,
             monto = ?,
             categoria = ?,
             fecha = ?,
             updated_at = ?
         WHERE id = ? AND usuario = ? AND eliminado = 0`,
        {
            bind: [
                datos.tipo,
                datos.concepto,
                datos.monto,
                datos.categoria,
                datos.fecha,
                ahora(),
                datos.id,
                datos.usuario
            ]
        }
    );

    return db.changes() > 0;
}

// ========================================
// ELIMINAR LÓGICAMENTE
// ========================================

function eliminar(datos) {
    db.exec(
        `UPDATE movimientos
         SET eliminado = 1,
             fecha_eliminacion = ?,
             updated_at = ?
         WHERE id = ? AND usuario = ? AND eliminado = 0`,
        {
            bind: [
                datos.fecha_eliminacion,
                ahora(),
                datos.id,
                datos.usuario
            ]
        }
    );

    return db.changes() > 0;
}

// ========================================
// RESTAURAR MOVIMIENTO
// ========================================

function restaurar(datos) {
    db.exec(
        `UPDATE movimientos
         SET eliminado = 0,
             fecha_eliminacion = NULL,
             updated_at = ?
         WHERE id = ? AND usuario = ? AND eliminado = 1`,
        {
            bind: [
                ahora(),
                datos.id,
                datos.usuario
            ]
        }
    );

    return db.changes() > 0;
}

// ========================================
// MIGRAR MOVIMIENTOS ANTIGUOS
// ========================================

function migrar(datos) {
    const usuario = datos.usuario;
    const movimientos = datos.movimientos || [];

    if (!usuario || !Array.isArray(movimientos)) {
        throw new Error("Los datos para migrar no son válidos.");
    }

    db.transaction(() => {
        movimientos.forEach(movimiento => {
            db.exec(
                `INSERT OR IGNORE INTO movimientos
                (id, usuario, tipo, concepto, monto, categoria, fecha,
                 comprobante, eliminado, fecha_eliminacion, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                {
                    bind: [
                        movimiento.id,
                        usuario,
                        movimiento.tipo || "egreso",
                        movimiento.concepto || "",
                        Number(movimiento.monto) || 0,
                        movimiento.categoria || "Otros",
                        movimiento.fecha || ahora().slice(0, 10),
                        movimiento.comprobante || "",
                        movimiento.eliminado ? 1 : 0,
                        movimiento.fechaEliminacion ||
                            movimiento.fecha_eliminacion ||
                            null,
                        movimiento.updated_at || ahora()
                    ]
                }
            );
        });
    });

    return movimientos.length;
}

// ========================================
// INCORPORAR MOVIMIENTOS RECIBIDOS DE LA NUBE
// ========================================

function mezclarNube(datos) {
    const usuario = datos.usuario;
    const movimientos = datos.movimientos || [];

    if (!usuario || !Array.isArray(movimientos)) {
        throw new Error("Los datos recibidos de la nube no son válidos.");
    }

    db.transaction(() => {
        movimientos.forEach(movimiento => {
            const fechaActualizacion =
                movimiento.updated_at || ahora();

            db.exec(
                `INSERT INTO movimientos
                (id, usuario, tipo, concepto, monto, categoria, fecha,
                 comprobante, eliminado, fecha_eliminacion, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)

                ON CONFLICT(id) DO UPDATE SET
                    usuario = excluded.usuario,
                    tipo = excluded.tipo,
                    concepto = excluded.concepto,
                    monto = excluded.monto,
                    categoria = excluded.categoria,
                    fecha = excluded.fecha,
                    comprobante = excluded.comprobante,
                    eliminado = excluded.eliminado,
                    fecha_eliminacion = excluded.fecha_eliminacion,
                    updated_at = excluded.updated_at

                WHERE excluded.updated_at >
                    COALESCE(movimientos.updated_at, '')`,
                {
                    bind: [
                        movimiento.id,
                        usuario,
                        movimiento.tipo,
                        movimiento.concepto,
                        Number(movimiento.monto),
                        movimiento.categoria,
                        movimiento.fecha,
                        movimiento.comprobante || "",
                        movimiento.eliminado ? 1 : 0,
                        movimiento.fecha_eliminacion || null,
                        fechaActualizacion
                    ]
                }
            );
        });
    });

    return movimientos.length;
}

// ========================================
// MENSAJES DEL WORKER
// ========================================

self.onmessage = async (event) => {
    const { id, accion, datos } = event.data;

    try {
        await iniciar();

        let resultado;

        switch (accion) {
            case "iniciar":
                resultado = "SQLite y OPFS iniciados correctamente.";
                break;

            case "listar":
                resultado = listar(datos.usuario);
                break;

            case "agregar":
                resultado = agregar(datos);
                break;

            case "modificar":
                resultado = modificar(datos);
                break;

            case "eliminar":
                resultado = eliminar(datos);
                break;

            case "restaurar":
                resultado = restaurar(datos);
                break;

            case "migrar":
                resultado = migrar(datos);
                break;

            case "mezclarNube":
                resultado = mezclarNube(datos);
                break;

            default:
                throw new Error("Operación desconocida: " + accion);
        }

        self.postMessage({
            id,
            correcto: true,
            resultado
        });

    } catch (error) {
        self.postMessage({
            id,
            correcto: false,
            error: error.message
        });
    }
};
