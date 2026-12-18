
import {
    iniciarBaseDatos,
    listarMovimientos,
    agregarMovimiento,
    modificarMovimiento,
    eliminarMovimiento as eliminarMovimientoDB,
    restaurarMovimiento,
    migrarMovimientos
} from "./db.js";

import { supabase } from "./supabase.js";
import { sincronizarMovimientos } from "./sync.js";

const CLOUD_NAME = "nprv2wb8";
const UPLOAD_PRESET = "sgg_comprobantes";

const auth = document.getElementById("auth");
const panel = document.getElementById("panel");
const msg = document.getElementById("msg");
const saludo = document.getElementById("saludo");
const feliz = document.getElementById("feliz");

const botonLogin = document.querySelector('button[onclick="login()"]');
const textoOriginalLogin = botonLogin
    ? botonLogin.textContent.trim()
    : "Ingresar";

let intervaloBloqueo = null;
let graficoCategorias = null;
let graficoComparacion = null;
let promesaInicioSQLite = null;

let aplicacionLista = false;
let temporizadorSincronizacion = null;

// ========================================
// SQLITE Y MIGRACIÓN DE MOVIMIENTOS
// ========================================

function asegurarSQLite() {
    if (!promesaInicioSQLite) {
        promesaInicioSQLite = iniciarBaseDatos();
    }

    return promesaInicioSQLite;
}

function generarId() {
    return crypto.randomUUID
        ? crypto.randomUUID()
        : String(Date.now() + Math.random());
}

function claveGastosUsuario(usuario) {
    return "gastos_" + usuario;
}

function claveMigracion(usuario) {
    return "sgg_sqlite_migrado_" + usuario;
}

function normalizarMovimiento(gasto) {
    return {
        id: String(gasto.id || generarId()),
        tipo: ["ingreso", "egreso"].includes(gasto.tipo)
            ? gasto.tipo
            : "egreso",
        concepto: String(gasto.concepto || ""),
        monto: Number(gasto.monto) || 0,
        categoria: gasto.categoria || "Otros",
        fecha: gasto.fecha || fechaHoy(),
        comprobante: gasto.comprobante || "",
        eliminado: Boolean(gasto.eliminado),
        fechaEliminacion:
            gasto.fechaEliminacion ||
            gasto.fecha_eliminacion ||
            null
    };
}

async function prepararMovimientosUsuario(usuario) {
    if (!usuario) {
        throw new Error("No hay un usuario activo.");
    }

    await asegurarSQLite();

    if (localStorage.getItem(claveMigracion(usuario)) !== "1") {
        let antiguos = [];

        try {
            antiguos = JSON.parse(
                localStorage.getItem(claveGastosUsuario(usuario)) || "[]"
            );
        } catch {
            antiguos = [];
        }

        if (!Array.isArray(antiguos)) {
            antiguos = [];
        }

        const movimientos = antiguos.map(normalizarMovimiento);

        await migrarMovimientos(usuario, movimientos);

        localStorage.setItem(claveMigracion(usuario), "1");
    }
}

async function obtenerGastos() {
    const usuario = localStorage.getItem("usuarioActivo");

    await prepararMovimientosUsuario(usuario);

    const filas = await listarMovimientos(usuario);

    return filas.map(gasto => ({
        ...gasto,
        monto: Number(gasto.monto),
        eliminado: Boolean(gasto.eliminado),
        fechaEliminacion: gasto.fecha_eliminacion || null
    }));
}

// ========================================
// SINCRONIZACIÓN CON SUPABASE
// ========================================

function mostrarEstadoSincronizacion(texto, error = false) {
    const mensaje = document.getElementById("mensajeMovimiento");

    if (!mensaje) return;

    mensaje.textContent = texto;
    mensaje.style.color = error ? "red" : "";
}

async function sincronizarNube() {
    const usuarioId = localStorage.getItem("usuarioActivoId");
    const usuario = localStorage.getItem("usuarioActivo");

    if (!usuarioId || !usuario) {
        throw new Error("No hay una sesión válida para sincronizar.");
    }

    return sincronizarMovimientos(usuarioId, usuario);
}

async function sincronizarAlIniciar() {
    try {
        mostrarEstadoSincronizacion("Sincronizando con la nube...");

        const resultado = await sincronizarNube();

        mostrarEstadoSincronizacion(
            "Sincronización completada. " +
            "Movimientos en el dispositivo: " +
            resultado.totalLocal + "."
        );

        return true;

    } catch (error) {
        console.error("Error de sincronización:", error);

        mostrarEstadoSincronizacion(
            "Los movimientos están guardados localmente, " +
            "pero no se pudieron sincronizar con la nube. " +
            "Se intentará nuevamente cuando haya conexión.",
            true
        );

        return false;
    }
}

function programarSincronizacion() {
    if (!aplicacionLista) return;

    if (temporizadorSincronizacion) {
        clearTimeout(temporizadorSincronizacion);
    }

    temporizadorSincronizacion = setTimeout(async () => {
        try {
            const resultado = await sincronizarNube();

            mostrarEstadoSincronizacion(
                "Movimiento guardado y sincronizado. " +
                "Total local: " + resultado.totalLocal + "."
            );

        } catch (error) {
            console.error("No se pudo sincronizar:", error);

            mostrarEstadoSincronizacion(
                "Movimiento guardado en este dispositivo. " +
                "No se pudo sincronizar con la nube; se reintentará.",
                true
            );
        }
    }, 700);
}

// Recibir avisos de escrituras realizadas en SQLite.
window.addEventListener("sgg:sqlite-write", () => {
    programarSincronizacion();
});

// Reintentar cuando vuelva la conexión a internet.
window.addEventListener("online", () => {
    if (aplicacionLista) {
        programarSincronizacion();
    }
});

// ========================================
// USUARIOS LOCALES Y PERFILES
// ========================================

function obtenerUsuarios() {
    let usuarios = [];

    try {
        usuarios = JSON.parse(
            localStorage.getItem("usuarios_sgg") || "null"
        );

        if (!Array.isArray(usuarios)) {
            usuarios = JSON.parse(
                localStorage.getItem("usuarios") || "[]"
            );
        }
    } catch {
        usuarios = [];
    }

    return Array.isArray(usuarios) ? usuarios : [];
}

function guardarPerfilLocal(perfil) {
    const usuarios = obtenerUsuarios();

    const indice = usuarios.findIndex(u =>
        u.usuario?.toLowerCase() === perfil.usuario?.toLowerCase() ||
        u.correo?.toLowerCase() === perfil.correo?.toLowerCase()
    );

    const perfilLimpio = {
        nombre: perfil.nombre || "",
        apellido: perfil.apellido || "",
        fecha: perfil.fecha || "",
        usuario: perfil.usuario || "",
        correo: perfil.correo || ""
    };

    if (indice >= 0) {
        usuarios[indice] = {
            ...usuarios[indice],
            ...perfilLimpio
        };

        delete usuarios[indice].password;
    } else {
        usuarios.push(perfilLimpio);
    }

    localStorage.setItem("usuarios_sgg", JSON.stringify(usuarios));
    localStorage.setItem("usuarios", JSON.stringify(usuarios));
}

function buscarUsuarioLocal(identificador) {
    const valor = identificador.trim().toLowerCase();

    return obtenerUsuarios().find(usuario =>
        usuario.usuario?.toLowerCase() === valor ||
        usuario.correo?.toLowerCase() === valor
    ) || null;
}

function limpiarPasswordLocal(correo) {
    const usuarios = obtenerUsuarios();

    usuarios.forEach(usuario => {
        if (usuario.correo?.toLowerCase() === correo.toLowerCase()) {
            delete usuario.password;
        }
    });

    localStorage.setItem("usuarios_sgg", JSON.stringify(usuarios));
    localStorage.setItem("usuarios", JSON.stringify(usuarios));
}

function verUsuarios() {
    const usuariosSeguros = obtenerUsuarios().map(usuario => ({
        nombre: usuario.nombre,
        apellido: usuario.apellido,
        usuario: usuario.usuario,
        correo: usuario.correo
    }));

    console.table(usuariosSeguros);
}

// ========================================
// ESTABLECER SESIÓN DE SUPABASE
// ========================================

async function establecerSesion(usuarioAuth) {
    if (!usuarioAuth?.id) {
        throw new Error("Supabase no devolvió un usuario válido.");
    }

    const { data: perfil, error } = await supabase
        .from("perfiles_sgg")
        .select("id, nombre, apellido, fecha_nacimiento, usuario, correo")
        .eq("id", usuarioAuth.id)
        .maybeSingle();

    if (error) {
        throw error;
    }

    const metadatos = usuarioAuth.user_metadata || {};

    const usuarioLocal = obtenerUsuarios().find(
        u => u.correo?.toLowerCase() === usuarioAuth.email?.toLowerCase()
    );

    const nombreUsuario =
        perfil?.usuario ||
        metadatos.usuario ||
        usuarioLocal?.usuario ||
        usuarioAuth.email;

    if (!nombreUsuario) {
        throw new Error("No se pudo identificar el usuario del SGG.");
    }

    localStorage.setItem("usuarioActivo", nombreUsuario);
    localStorage.setItem("usuarioActivoId", usuarioAuth.id);

    guardarPerfilLocal({
        nombre: perfil?.nombre || metadatos.nombre || usuarioLocal?.nombre,
        apellido: perfil?.apellido || metadatos.apellido || usuarioLocal?.apellido,
        fecha: perfil?.fecha_nacimiento || metadatos.fecha || usuarioLocal?.fecha,
        usuario: nombreUsuario,
        correo: usuarioAuth.email
    });

    limpiarPasswordLocal(usuarioAuth.email);

    await mostrarPanel();
}

// ========================================
// CONTRASEÑAS
// ========================================

function validarRequisitos(password, prefijo) {
    const requisitos = [
        { id: prefijo + "Largo", cumple: password.length >= 8 },
        { id: prefijo + "Mayus", cumple: /[A-Z]/.test(password) },
        { id: prefijo + "Minus", cumple: /[a-z]/.test(password) },
        { id: prefijo + "Numero", cumple: /[0-9]/.test(password) },
        { id: prefijo + "Simbolo", cumple: /[^A-Za-z0-9]/.test(password) }
    ];

    requisitos.forEach(req => {
        const elemento = document.getElementById(req.id);

        if (elemento) {
            const texto = elemento.textContent.substring(2);

            elemento.textContent =
                (req.cumple ? "✔ " : "✖ ") + texto;

            elemento.style.color = req.cumple ? "green" : "red";
        }
    });

    return requisitos.every(req => req.cumple);
}

// ========================================
// BLOQUEO DE LOGIN
// ========================================

function iniciarBloqueoLogin() {
    if (!botonLogin) return;

    const tiempoFinal = Number(
        localStorage.getItem("bloqueoLoginHasta")
    );

    if (intervaloBloqueo) {
        clearInterval(intervaloBloqueo);
    }

    botonLogin.disabled = true;
    botonLogin.style.opacity = "0.5";
    botonLogin.style.cursor = "not-allowed";

    function actualizarCuentaRegresiva() {
        const segundosRestantes = Math.ceil(
            (tiempoFinal - Date.now()) / 1000
        );

        if (segundosRestantes <= 0) {
            clearInterval(intervaloBloqueo);
            intervaloBloqueo = null;

            localStorage.removeItem("bloqueoLoginHasta");
            localStorage.removeItem("intentosLogin");

            botonLogin.disabled = false;
            botonLogin.textContent = textoOriginalLogin;
            botonLogin.style.opacity = "1";
            botonLogin.style.cursor = "pointer";

            if (msg) {
                msg.textContent = "Ya podés volver a iniciar sesión.";
            }

            return;
        }

        botonLogin.textContent =
            "Bloqueado (" + segundosRestantes + "s)";

        if (msg) {
            msg.textContent =
                "Demasiados intentos. Esperá " +
                segundosRestantes + " segundos.";
        }
    }

    actualizarCuentaRegresiva();
    intervaloBloqueo = setInterval(actualizarCuentaRegresiva, 1000);
}

function registrarIntentoFallido() {
    let intentos = Number(
        localStorage.getItem("intentosLogin")
    ) || 0;

    intentos++;

    if (intentos >= 3) {
        localStorage.setItem(
            "bloqueoLoginHasta",
            Date.now() + 30000
        );

        localStorage.removeItem("intentosLogin");
        iniciarBloqueoLogin();

    } else {
        localStorage.setItem("intentosLogin", intentos);

        if (msg) {
            msg.textContent =
                "Correo, usuario o contraseña incorrectos. Intentos: " +
                intentos + " de 3.";
        }
    }
}

// ========================================
// LOGIN CON SUPABASE
// ========================================

async function login() {
    const tiempoFinal = Number(
        localStorage.getItem("bloqueoLoginHasta")
    );

    if (tiempoFinal && Date.now() < tiempoFinal) {
        iniciarBloqueoLogin();
        return;
    }

    const identificador = document
        .getElementById("loginUser")
        .value.trim();

    const password = document
        .getElementById("loginPass")
        .value;

    if (!identificador || !password) {
        msg.textContent = "Completá el usuario y la contraseña.";
        return;
    }

    const usuarioLocal = buscarUsuarioLocal(identificador);

    const correo = identificador.includes("@")
        ? identificador.toLowerCase()
        : usuarioLocal?.correo?.toLowerCase();

    if (!correo) {
        msg.textContent =
            "No encontramos ese usuario. Probá ingresando tu correo electrónico.";
        return;
    }

    botonLogin.disabled = true;
    msg.textContent = "Verificando tus datos...";

    try {
        const { data, error } = await supabase.auth.signInWithPassword({
            email: correo,
            password
        });

        if (!error && data.user) {
            localStorage.removeItem("intentosLogin");
            localStorage.removeItem("bloqueoLoginHasta");

            await establecerSesion(data.user);
            return;
        }

        const esCuentaAntigua =
            usuarioLocal &&
            usuarioLocal.password &&
            usuarioLocal.password === password;

        if (esCuentaAntigua) {
            msg.textContent =
                "Vinculando tu cuenta anterior con Supabase...";

            const { data: registro, error: errorRegistro } =
                await supabase.auth.signUp({
                    email: correo,
                    password,
                    options: {
                        emailRedirectTo: new URL(
                            "index.html",
                            window.location.href
                        ).toString(),

                        data: {
                            nombre: usuarioLocal.nombre || "",
                            apellido: usuarioLocal.apellido || "",
                            fecha: usuarioLocal.fecha || "",
                            usuario: usuarioLocal.usuario
                        }
                    }
                });

            if (errorRegistro) {
                console.error(errorRegistro);

                throw new Error(
                    "No se pudo vincular la cuenta anterior. " +
                    "Revisá tus datos o utilizá la recuperación de contraseña."
                );
            }

            guardarPerfilLocal({
                nombre: usuarioLocal.nombre,
                apellido: usuarioLocal.apellido,
                fecha: usuarioLocal.fecha,
                usuario: usuarioLocal.usuario,
                correo
            });

            limpiarPasswordLocal(correo);

            if (registro.session && registro.user) {
                localStorage.removeItem("intentosLogin");
                localStorage.removeItem("bloqueoLoginHasta");

                await establecerSesion(registro.user);
            } else {
                msg.textContent =
                    "Tu cuenta anterior fue vinculada. Revisá tu correo electrónico y confirmá la cuenta antes de iniciar sesión.";
            }

            return;
        }

        registrarIntentoFallido();

    } catch (error) {
        console.error("Error de inicio de sesión:", error);

        if (msg && !msg.textContent.startsWith("Bloqueado")) {
            msg.textContent = error.message;
        }

    } finally {
        if (
            botonLogin &&
            !localStorage.getItem("bloqueoLoginHasta")
        ) {
            botonLogin.disabled = false;
        }
    }
}

// ========================================
// FECHAS
// ========================================

function fechaHoy() {
    const fecha = new Date();

    const local = new Date(
        fecha.getTime() - fecha.getTimezoneOffset() * 60000
    );

    return local.toISOString().slice(0, 10);
}

function fechaValida(fecha) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
        return false;
    }

    const valor = new Date(fecha + "T00:00:00");

    return (
        !isNaN(valor.getTime()) &&
        valor.toISOString().slice(0, 10) === fecha
    );
}

// ========================================
// COMPROBANTES EN CLOUDINARY
// ========================================

async function subirComprobante(archivo) {
    if (!archivo) return "";

    const tiposPermitidos = [
        "image/jpeg",
        "image/png",
        "image/webp"
    ];

    if (!tiposPermitidos.includes(archivo.type)) {
        throw new Error("El comprobante debe ser JPG, PNG o WEBP.");
    }

    if (archivo.size > 5 * 1024 * 1024) {
        throw new Error("La imagen no puede superar los 5 MB.");
    }

    const datos = new FormData();
    datos.append("file", archivo);
    datos.append("upload_preset", UPLOAD_PRESET);

    const respuesta = await fetch(
        `https://api.cloudinary.com/v1_1/${CLOUD_NAME}/image/upload`,
        {
            method: "POST",
            body: datos
        }
    );

    const resultado = await respuesta.json();

    if (!respuesta.ok || !resultado.secure_url) {
        throw new Error(
            "No se pudo subir el comprobante a Cloudinary."
        );
    }

    return resultado.secure_url;
}

// ========================================
// AGREGAR MOVIMIENTO
// ========================================

async function agregarGasto() {
    const tipo = document.getElementById("tipo").value;
    const concepto = document.getElementById("concepto").value.trim();
    const montoTexto = document.getElementById("monto").value;
    const monto = Number(montoTexto);
    const categoria = document.getElementById("categoria").value;
    const fecha = document.getElementById("fecha").value;
    const archivo = document.getElementById("comprobante").files[0];

    const mensaje = document.getElementById("mensajeMovimiento");

    const boton = document.querySelector(
        'button[onclick="agregarGasto()"]'
    );

    if (!concepto || !montoTexto || !fecha) {
        mensaje.textContent =
            "Completá el concepto, monto y fecha.";
        return;
    }

    if (!Number.isFinite(monto) || monto <= 0) {
        mensaje.textContent =
            "Ingresá un monto válido mayor que cero.";
        return;
    }

    if (!["ingreso", "egreso"].includes(tipo)) {
        mensaje.textContent = "Seleccioná un tipo válido.";
        return;
    }

    if (!fechaValida(fecha) || fecha > fechaHoy()) {
        mensaje.textContent =
            "Ingresá una fecha válida que no sea futura.";
        return;
    }

    const usuario = localStorage.getItem("usuarioActivo");

    if (!usuario) {
        mensaje.textContent =
            "La sesión no está activa. Volvé a iniciar sesión.";
        return;
    }

    boton.disabled = true;

    mensaje.textContent = archivo
        ? "Subiendo comprobante..."
        : "Guardando movimiento...";

    try {
        await prepararMovimientosUsuario(usuario);

        const comprobante = await subirComprobante(archivo);

        await agregarMovimiento({
            id: generarId(),
            usuario,
            tipo,
            concepto,
            monto,
            categoria,
            fecha,
            comprobante
        });

        document.getElementById("concepto").value = "";
        document.getElementById("monto").value = "";
        document.getElementById("fecha").value = fechaHoy();
        document.getElementById("comprobante").value = "";

        mensaje.textContent =
            "Movimiento guardado localmente. Sincronizando...";

        await cargarGastos();

    } catch (error) {
        console.error(error);

        mensaje.textContent =
            "No se pudo guardar el movimiento: " + error.message;

    } finally {
        boton.disabled = false;
    }
}

// ========================================
// EDITAR MOVIMIENTO
// ========================================

async function editarGasto(id) {
    try {
        const gastos = await obtenerGastos();

        const gasto = gastos.find(
            g => g.id === id && !g.eliminado
        );

        if (!gasto) return;

        const concepto = prompt(
            "Modificar concepto:",
            gasto.concepto
        );

        if (concepto === null) return;

        if (!concepto.trim()) {
            alert("El concepto no puede estar vacío.");
            return;
        }

        const montoTexto = prompt(
            "Modificar monto:",
            gasto.monto
        );

        if (montoTexto === null) return;

        const monto = Number(montoTexto);

        if (!Number.isFinite(monto) || monto <= 0) {
            alert("Ingresá un monto válido.");
            return;
        }

        const fecha = prompt(
            "Modificar fecha (AAAA-MM-DD):",
            gasto.fecha
        );

        if (fecha === null) return;

        if (!fechaValida(fecha) || fecha > fechaHoy()) {
            alert("Ingresá una fecha válida que no sea futura.");
            return;
        }

        const categorias = [
            "Comida",
            "Transporte",
            "Hogar",
            "Educación",
            "Ocio",
            "Salario",
            "Otros"
        ];

        const categoria = prompt(
            "Modificar categoría:\n" + categorias.join(", "),
            gasto.categoria
        );

        if (categoria === null) return;

        if (!categorias.includes(categoria)) {
            alert("La categoría no es válida.");
            return;
        }

        const tipo = prompt(
            "Tipo de movimiento: ingreso o egreso",
            gasto.tipo
        );

        if (tipo === null) return;

        if (!["ingreso", "egreso"].includes(tipo.toLowerCase())) {
            alert("El tipo debe ser ingreso o egreso.");
            return;
        }

        const usuario = localStorage.getItem("usuarioActivo");

        await modificarMovimiento({
            id: gasto.id,
            usuario,
            concepto: concepto.trim(),
            monto,
            fecha,
            categoria,
            tipo: tipo.toLowerCase()
        });

        await cargarGastos();

        alert("Movimiento modificado correctamente.");

    } catch (error) {
        console.error(error);

        alert(
            "No se pudo modificar el movimiento: " + error.message
        );
    }
}

// ========================================
// BORRADO LÓGICO
// ========================================

async function eliminarGasto(id) {
    if (!confirm("¿Querés mover este movimiento a la papelera?")) {
        return;
    }

    try {
        const usuario = localStorage.getItem("usuarioActivo");

        await eliminarMovimientoDB(id, usuario);
        await cargarGastos();

    } catch (error) {
        console.error(error);

        alert(
            "No se pudo eliminar el movimiento: " + error.message
        );
    }
}

// ========================================
// RESTAURAR MOVIMIENTO
// ========================================

async function restaurarGasto(id) {
    try {
        const usuario = localStorage.getItem("usuarioActivo");

        await restaurarMovimiento(id, usuario);
        await cargarGastos();

    } catch (error) {
        console.error(error);

        alert(
            "No se pudo restaurar el movimiento: " + error.message
        );
    }
}

// ========================================
// ESCAPAR HTML
// ========================================

function escaparHTML(texto) {
    return String(texto).replace(/[&<>"']/g, caracter => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[caracter]);
}

// ========================================
// CARGAR MOVIMIENTOS
// ========================================

async function cargarGastos() {
    const tabla = document.getElementById("tablaGastos");
    const tablaEliminados = document.getElementById("tablaEliminados");

    if (!tabla || !tablaEliminados) return;

    try {
        tabla.innerHTML = "";
        tablaEliminados.innerHTML = "";

        const gastos = await obtenerGastos();

        const activos = gastos.filter(g => !g.eliminado);
        const eliminados = gastos.filter(g => g.eliminado);

        const filtro =
            document.getElementById("filtroTipo")?.value || "todos";

        activos
            .filter(g => filtro === "todos" || g.tipo === filtro)
            .forEach(gasto => {
                const fila = document.createElement("tr");

                const comprobanteValido =
                    typeof gasto.comprobante === "string" &&
                    gasto.comprobante.startsWith(
                        "https://res.cloudinary.com/"
                    );

                const enlace = comprobanteValido
                    ? `<a href="${escaparHTML(gasto.comprobante)}" target="_blank" rel="noopener noreferrer">Ver imagen</a>`
                    : "Sin comprobante";

                fila.innerHTML = `
                    <td>${escaparHTML(gasto.tipo)}</td>
                    <td>${escaparHTML(gasto.concepto)}</td>
                    <td>$${Number(gasto.monto).toFixed(2)}</td>
                    <td>${escaparHTML(gasto.categoria)}</td>
                    <td>${escaparHTML(gasto.fecha)}</td>
                    <td>${enlace}</td>
                    <td>
                        <button class="btn-accion"
                            onclick="editarGasto('${gasto.id}')">
                            Editar
                        </button>
                        <button class="btn-eliminar"
                            onclick="eliminarGasto('${gasto.id}')">
                            Eliminar
                        </button>
                    </td>
                `;

                tabla.appendChild(fila);
            });

        eliminados.forEach(gasto => {
            const fila = document.createElement("tr");

            fila.innerHTML = `
                <td>${escaparHTML(gasto.concepto)}</td>
                <td>$${Number(gasto.monto).toFixed(2)}</td>
                <td>${escaparHTML(gasto.fecha)}</td>
                <td>
                    <button class="btn-accion"
                        onclick="restaurarGasto('${gasto.id}')">
                        Restaurar
                    </button>
                </td>
            `;

            tablaEliminados.appendChild(fila);
        });

        actualizarResumen(activos);
        actualizarGraficos(activos);

    } catch (error) {
        console.error(error);

        const mensaje =
            document.getElementById("mensajeMovimiento");

        if (mensaje) {
            mensaje.textContent =
                "Error al cargar los movimientos: " + error.message;
        }
    }
}

// ========================================
// RESUMEN
// ========================================

function actualizarResumen(gastos) {
    const ingresos = gastos
        .filter(g => g.tipo === "ingreso")
        .reduce((total, g) => total + Number(g.monto), 0);

    const egresos = gastos
        .filter(g => g.tipo === "egreso")
        .reduce((total, g) => total + Number(g.monto), 0);

    document.getElementById("totalIngresos").textContent =
        ingresos.toFixed(2);

    document.getElementById("totalEgresos").textContent =
        egresos.toFixed(2);

    document.getElementById("balance").textContent =
        (ingresos - egresos).toFixed(2);

    document.getElementById("cantidad").textContent =
        gastos.length;
}

// ========================================
// GRÁFICOS
// ========================================

function actualizarGraficos(gastos) {
    if (typeof Chart === "undefined") return;

    const categorias = {};

    gastos
        .filter(g => g.tipo === "egreso")
        .forEach(gasto => {
            categorias[gasto.categoria] =
                (categorias[gasto.categoria] || 0) +
                Number(gasto.monto);
        });

    const etiquetas = Object.keys(categorias);
    const valores = Object.values(categorias);

    const contextoCategorias =
        document.getElementById("graficoCategorias");

    if (contextoCategorias) {
        if (graficoCategorias) {
            graficoCategorias.destroy();
        }

        graficoCategorias = new Chart(contextoCategorias, {
            type: "doughnut",
            data: {
                labels: etiquetas,
                datasets: [{
                    data: valores
                }]
            },
            options: {
                responsive: true,
                plugins: {
                    legend: {
                        position: "bottom"
                    }
                }
            }
        });
    }

    const totalIngresos = gastos
        .filter(g => g.tipo === "ingreso")
        .reduce((total, g) => total + Number(g.monto), 0);

    const totalEgresos = gastos
        .filter(g => g.tipo === "egreso")
        .reduce((total, g) => total + Number(g.monto), 0);

    const contextoComparacion =
        document.getElementById("graficoComparacion");

    if (contextoComparacion) {
        if (graficoComparacion) {
            graficoComparacion.destroy();
        }

        graficoComparacion = new Chart(contextoComparacion, {
            type: "bar",
            data: {
                labels: ["Ingresos", "Egresos"],
                datasets: [{
                    label: "Monto total",
                    data: [totalIngresos, totalEgresos]
                }]
            },
            options: {
                responsive: true,
                plugins: {
                    legend: {
                        display: false
                    }
                }
            }
        });
    }
}

// ========================================
// MOSTRAR PANEL
// ========================================

async function mostrarPanel() {
    if (!auth || !panel) return;

    const usuario = localStorage.getItem("usuarioActivo");

    if (!usuario) return;

    await prepararMovimientosUsuario(usuario);

    auth.classList.add("hidden");
    panel.classList.remove("hidden");

    saludo.textContent = "Bienvenido, " + usuario;

    if (feliz) {
        feliz.style.display = "flex";

        setTimeout(() => {
            feliz.style.display = "none";
        }, 2500);
    }

    const fecha = document.getElementById("fecha");

    if (fecha && !fecha.value) {
        fecha.value = fechaHoy();
    }

    await cargarGastos();

    // Intentar sincronizar sin impedir el uso local del sistema.
    await sincronizarAlIniciar();

    aplicacionLista = true;
}

// ========================================
// CERRAR SESIÓN
// ========================================

async function cerrarSesion() {
    try {
        const { error } = await supabase.auth.signOut();

        if (error) {
            throw error;
        }

        aplicacionLista = false;

        localStorage.removeItem("usuarioActivo");
        localStorage.removeItem("usuarioActivoId");

        location.reload();

    } catch (error) {
        console.error(error);

        alert(
            "No se pudo cerrar la sesión: " + error.message
        );
    }
}

// ========================================
// TEMA
// ========================================

function aplicarTema() {
    const temaGuardado = localStorage.getItem("tema");
    const botonTema = document.getElementById("themeBtn");

    if (!botonTema) return;

    if (temaGuardado === "oscuro") {
        document.body.classList.add("dark");
    } else {
        document.body.classList.remove("dark");
    }

    botonTema.textContent =
        document.body.classList.contains("dark") ? "☀️" : "🌙";
}

aplicarTema();

const botonTema = document.getElementById("themeBtn");

if (botonTema) {
    botonTema.addEventListener("click", () => {
        const oscuro = document.body.classList.toggle("dark");

        localStorage.setItem(
            "tema",
            oscuro ? "oscuro" : "claro"
        );

        botonTema.textContent = oscuro ? "☀️" : "🌙";
    });
}

// ========================================
// FUNCIONES GLOBALES PARA EL HTML
// ========================================

Object.assign(window, {
    verUsuarios,
    login,
    agregarGasto,
    editarGasto,
    eliminarGasto,
    restaurarGasto,
    cargarGastos,
    cerrarSesion,
    mostrarPanel
});

// ========================================
// INICIAR APLICACIÓN
// ========================================

async function iniciarAplicacion() {
    try {
        await asegurarSQLite();

        const { data, error } = await supabase.auth.getSession();

        if (error) {
            throw error;
        }

        if (data.session?.user) {
            await establecerSesion(data.session.user);

        } else {
            localStorage.removeItem("usuarioActivo");
            localStorage.removeItem("usuarioActivoId");

            if (
                localStorage.getItem("bloqueoLoginHasta") &&
                botonLogin
            ) {
                iniciarBloqueoLogin();
            }
        }

    } catch (error) {
        console.error("Error al iniciar SGG:", error);

        if (msg) {
            msg.textContent =
                "No se pudo iniciar el sistema: " + error.message;
        }
    }
}

iniciarAplicacion();
