
import { supabase } from "./supabase.js";

const formulario = document.getElementById("registerForm");
const campoPassword = document.getElementById("regPass");
const botonRegistro = formulario.querySelector('button[type="submit"]');
const mensaje = document.getElementById("msg");

// Obtener los perfiles antiguos para conservar la compatibilidad.
function obtenerUsuariosLocales() {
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

// Guardar únicamente datos del perfil, nunca la contraseña.
function guardarPerfilLocal(perfil) {
    const usuarios = obtenerUsuariosLocales();

    const indice = usuarios.findIndex(
        u => u.usuario?.toLowerCase() === perfil.usuario.toLowerCase()
    );

    if (indice >= 0) {
        usuarios[indice] = {
            ...usuarios[indice],
            ...perfil,
            password: undefined
        };
    } else {
        usuarios.push(perfil);
    }

    localStorage.setItem("usuarios_sgg", JSON.stringify(usuarios));
    localStorage.setItem("usuarios", JSON.stringify(usuarios));
}

// Comprobar los requisitos de la contraseña.
function actualizarRequisitos() {
    const password = campoPassword.value;

    const requisitos = [
        {
            id: "reqLargo",
            cumple: password.length >= 8,
            texto: "Mínimo 8 caracteres"
        },
        {
            id: "reqMayus",
            cumple: /[A-Z]/.test(password),
            texto: "Una mayúscula"
        },
        {
            id: "reqMinus",
            cumple: /[a-z]/.test(password),
            texto: "Una minúscula"
        },
        {
            id: "reqNumero",
            cumple: /[0-9]/.test(password),
            texto: "Un número"
        },
        {
            id: "reqSimbolo",
            cumple: /[^A-Za-z0-9]/.test(password),
            texto: "Un símbolo"
        }
    ];

    let todosCumplidos = true;

    requisitos.forEach(requisito => {
        const elemento = document.getElementById(requisito.id);

        if (!elemento) return;

        if (requisito.cumple) {
            elemento.textContent = "✔ " + requisito.texto;
            elemento.style.color = "green";
        } else {
            elemento.textContent = "✖ " + requisito.texto;
            elemento.style.color = "red";
            todosCumplidos = false;
        }
    });

    botonRegistro.disabled = !todosCumplidos;
    botonRegistro.style.opacity = todosCumplidos ? "1" : "0.5";
    botonRegistro.style.cursor = todosCumplidos
        ? "pointer"
        : "not-allowed";

    return todosCumplidos;
}

campoPassword.addEventListener("input", actualizarRequisitos);

// Registrar al usuario mediante Supabase Auth.
formulario.addEventListener("submit", async event => {
    event.preventDefault();

    const nombre = document.getElementById("regNombre").value.trim();
    const apellido = document.getElementById("regApellido").value.trim();
    const fecha = document.getElementById("regFecha").value;
    const usuario = document.getElementById("regUsuario").value.trim();
    const correo = document.getElementById("regCorreo").value
        .trim()
        .toLowerCase();

    const password = campoPassword.value;
    const repetirPass =
        document.getElementById("regRepetirPass").value;

    const soloLetras = /^[\p{L}\s'-]+$/u;
    const formatoCorreo = /^[^\s@]+@[^\s@]+(?:\.[A-Za-z]{2,})+$/;

    if (
        !nombre || !apellido || !fecha ||
        !usuario || !correo || !password || !repetirPass
    ) {
        mensaje.textContent = "Completá todos los campos.";
        return;
    }

    if (!soloLetras.test(nombre) || !soloLetras.test(apellido)) {
        mensaje.textContent =
            "El nombre y el apellido solo pueden contener letras.";
        return;
    }

    const nacimiento = new Date(fecha + "T00:00:00");
    const hoy = new Date();

    let edad = hoy.getFullYear() - nacimiento.getFullYear();

    const diferenciaMes = hoy.getMonth() - nacimiento.getMonth();

    if (
        diferenciaMes < 0 ||
        (diferenciaMes === 0 && hoy.getDate() < nacimiento.getDate())
    ) {
        edad--;
    }

    if (
        isNaN(nacimiento.getTime()) ||
        nacimiento > hoy ||
        edad < 14
    ) {
        mensaje.textContent =
            "Debés tener al menos 14 años para registrarte.";
        return;
    }

    if (!formatoCorreo.test(correo)) {
        mensaje.textContent =
            "Ingresá un correo electrónico válido.";
        return;
    }

    if (!actualizarRequisitos()) {
        mensaje.textContent =
            "La contraseña no cumple todos los requisitos.";
        return;
    }

    if (password !== repetirPass) {
        mensaje.textContent = "Las contraseñas no coinciden.";
        return;
    }

    const usuariosLocales = obtenerUsuariosLocales();

    if (usuariosLocales.some(
        u => u.usuario?.toLowerCase() === usuario.toLowerCase()
    )) {
        mensaje.textContent =
            "Ese nombre de usuario ya está ocupado.";
        return;
    }

    if (usuariosLocales.some(
        u => u.correo?.toLowerCase() === correo
    )) {
        mensaje.textContent =
            "Ese correo ya está registrado en este dispositivo.";
        return;
    }

    botonRegistro.disabled = true;
    mensaje.textContent = "Creando tu cuenta...";

    try {
        const { data, error } = await supabase.auth.signUp({
            email: correo,
            password,
            options: {
                emailRedirectTo: new URL(
                    "index.html",
                    window.location.href
                ).toString(),

                data: {
                    nombre,
                    apellido,
                    fecha,
                    usuario
                }
            }
        });

        if (error) {
            console.error("Error de registro:", error);

            if (error.message.toLowerCase().includes("already registered")) {
                mensaje.textContent =
                    "Ese correo ya está registrado.";
            } else if (
                error.message.toLowerCase().includes(
                    "database error saving new user"
                )
            ) {
                mensaje.textContent =
                    "No se pudo crear el perfil. Puede que ese usuario ya exista.";
            } else {
                mensaje.textContent =
                    "No se pudo crear la cuenta: " + error.message;
            }

            return;
        }

        if (!data.user) {
            throw new Error("Supabase no devolvió los datos de la cuenta.");
        }

        guardarPerfilLocal({
            nombre,
            apellido,
            fecha,
            usuario,
            correo
        });

        if (data.session) {
            mensaje.textContent =
                "¡Cuenta creada correctamente! Ya podés volver al inicio.";
        } else {
            mensaje.textContent =
                "¡Cuenta creada! Revisá tu correo y confirmá la dirección para poder iniciar sesión.";
        }

        formulario.reset();
        actualizarRequisitos();

    } catch (error) {
        console.error(error);
        mensaje.textContent =
            "Ocurrió un error al registrarte: " + error.message;

    } finally {
        botonRegistro.disabled = !actualizarRequisitos();
    }
});

actualizarRequisitos();
