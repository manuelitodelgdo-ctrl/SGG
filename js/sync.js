
import { supabase } from "./supabase.js";

import {
    listarMovimientos,
    mezclarMovimientosNube
} from "./db.js";

let colaSincronizacion = Promise.resolve();

function normalizarFecha(fecha) {
    const valor = new Date(fecha || 0);

    if (isNaN(valor.getTime())) {
        return new Date(0).toISOString();
    }

    return valor.toISOString();
}

async function ejecutarSincronizacion(usuarioId, usuario) {
    if (!usuarioId || !usuario) {
        throw new Error("No se identificó al usuario para sincronizar.");
    }

    // 1. Descargar los movimientos del usuario autenticado.
    const { data: movimientosNube, error } = await supabase
        .from("movimientos_sgg")
        .select(`
            id,
            tipo,
            concepto,
            monto,
            categoria,
            fecha,
            comprobante,
            eliminado,
            fecha_eliminacion,
            updated_at
        `)
        .eq("user_id", usuarioId);

    if (error) {
        throw error;
    }

    const remotos = movimientosNube || [];

    // Normalizar fechas y formatos para SQLite.
    const movimientosLocales = remotos.map(movimiento => ({
        ...movimiento,
        monto: Number(movimiento.monto),
        eliminado: Boolean(movimiento.eliminado),
        updated_at: normalizarFecha(movimiento.updated_at)
    }));

    // 2. Incorporar en SQLite los movimientos más nuevos de la nube.
    await mezclarMovimientosNube(usuario, movimientosLocales);

    // 3. Volver a consultar SQLite después de la mezcla.
    const locales = await listarMovimientos(usuario);

    const nubePorId = new Map(
        remotos.map(movimiento => [
            movimiento.id,
            movimiento
        ])
    );

    // 4. Detectar movimientos nuevos o modificados localmente.
    const pendientes = locales.filter(local => {
        const remoto = nubePorId.get(local.id);

        if (!remoto) {
            return true;
        }

        const fechaLocal = Date.parse(
            normalizarFecha(local.updated_at)
        );

        const fechaRemota = Date.parse(
            normalizarFecha(remoto.updated_at)
        );

        return fechaLocal > fechaRemota;
    });

    // 5. Preparar los registros para Supabase.
    const registros = pendientes.map(local => ({
        id: local.id,
        user_id: usuarioId,
        tipo: local.tipo,
        concepto: local.concepto,
        monto: Number(local.monto),
        categoria: local.categoria,
        fecha: local.fecha,
        comprobante: local.comprobante || "",
        eliminado: Boolean(local.eliminado),
        fecha_eliminacion:
            local.fecha_eliminacion ||
            local.fechaEliminacion ||
            null,
        updated_at: normalizarFecha(local.updated_at)
    }));

    // 6. Subir los movimientos nuevos o modificados.
    if (registros.length > 0) {
        const { error: errorSubida } = await supabase
            .from("movimientos_sgg")
            .upsert(registros, {
                onConflict: "id"
            });

        if (errorSubida) {
            throw errorSubida;
        }
    }

    return {
        descargados: remotos.length,
        subidos: registros.length,
        totalLocal: locales.length
    };
}

// Evitar que dos sincronizaciones se ejecuten simultáneamente.
export function sincronizarMovimientos(usuarioId, usuario) {
    const tarea = colaSincronizacion.then(
        () => ejecutarSincronizacion(usuarioId, usuario),
        () => ejecutarSincronizacion(usuarioId, usuario)
    );

    colaSincronizacion = tarea.catch(() => {});

    return tarea;
}
