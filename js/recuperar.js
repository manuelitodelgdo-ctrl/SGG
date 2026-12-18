
import { supabase } from "./supabase.js";

const correo = document.getElementById("recCorreo");
const password = document.getElementById("recPass");
const repetir = document.getElementById("recRepetirPass");
const mensaje = document.getElementById("msg");

const boton = document.querySelector(
    'button[onclick="recuperarPassword()"]'
);

const contenedorPassword = password.closest(".password-container");
const contenedorRepetir = repetir.closest(".password-container");

let modoCambio = false;

function mostrarCamposSolicitud() {
    modoCambio = false;

    correo.disabled = false;
    password.disabled = true;
    repetir.disabled = true;

    contenedorPassword.classList.add("hidden");
    contenedorRepetir.classList.add("hidden");

    boton.textContent = "Enviar enlace de recuperación";
}

function mostrarCamposRecuperacion(email = "") {
    modoCambio = true;

    contenedorPassword.classList.remove("hidden");
    contenedorRepetir.classList.remove("hidden");

    correo.disabled = true;
    password.disabled = false;
    repetir.disabled = false;

    if (email) {
        correo.value = email;
    }

    boton.textContent = "Actualizar contraseña";

    mensaje.textContent =
        "Ingresá tu nueva contraseña y repetila para confirmar.";
}

// Detectar la sesión especial de recuperación.
supabase.auth.onAuthStateChange((evento, session) => {
    if (evento === "PASSWORD_RECOVERY" && session) {
        mostrarCamposRecuperacion(session.user.email);
    }
});

// Revisar si el enlace del correo es válido.
async function comprobarEnlaceRecuperacion() {
    mostrarCamposSolicitud();

    const parametros = new URLSearchParams(
        window.location.search
    );

    const hash = window.location.hash;

    const esEnlaceRecuperacion =
        hash.includes("type=recovery") ||
        parametros.has("code");

    if (!esEnlaceRecuperacion) {
        return;
    }

    try {
        const { data, error } = await supabase.auth.getSession();

        if (error) {
            throw error;
        }

        if (data.session) {
            mostrarCamposRecuperacion(data.session.user.email);
        } else {
            mensaje.textContent =
                "El enlace no es válido o ya venció. Solicitá uno nuevo.";
        }

    } catch (error) {
        console.error(error);

        mensaje.textContent =
            "No se pudo verificar el enlace. Solicitá uno nuevo.";
    }
}

// Solicitar enlace o actualizar contraseña.
window.recuperarPassword = async function () {
    boton.disabled = true;

    try {
        if (!modoCambio) {
            const email = correo.value.trim().toLowerCase();

            if (!email) {
                mensaje.textContent =
                    "Ingresá tu correo electrónico.";
                return;
            }

            const formatoCorreo =
                /^[^\s@]+@[^\s@]+(?:\.[A-Za-z]{2,})+$/;

            if (!formatoCorreo.test(email)) {
                mensaje.textContent =
                    "Ingresá un correo electrónico válido.";
                return;
            }

            mensaje.textContent = "Enviando enlace...";

            const { error } =
                await supabase.auth.resetPasswordForEmail(email, {
                    redirectTo: new URL(
                        "recuperar.html",
                        window.location.href
                    ).toString()
                });

            if (error) {
                throw error;
            }

            mensaje.textContent =
                "Si existe una cuenta con ese correo, recibirás un enlace para recuperar tu contraseña.";

            correo.value = "";

            return;
        }

        const nuevaPass = password.value;
        const repetirPass = repetir.value;

        const segura =
            nuevaPass.length >= 8 &&
            /[A-Z]/.test(nuevaPass) &&
            /[a-z]/.test(nuevaPass) &&
            /[0-9]/.test(nuevaPass) &&
            /[^A-Za-z0-9]/.test(nuevaPass);

        if (!segura) {
            mensaje.textContent =
                "La contraseña debe tener 8 caracteres, mayúscula, minúscula, número y símbolo.";
            return;
        }

        if (nuevaPass !== repetirPass) {
            mensaje.textContent =
                "Las contraseñas no coinciden.";
            return;
        }

        mensaje.textContent = "Actualizando contraseña...";

        const { error } = await supabase.auth.updateUser({
            password: nuevaPass
        });

        if (error) {
            throw error;
        }

        // Cerrar la sesión de recuperación para solicitar
        // un nuevo inicio de sesión con la contraseña actualizada.
        await supabase.auth.signOut();

        mensaje.textContent =
            "¡Contraseña actualizada correctamente! Ya podés iniciar sesión.";

        password.value = "";
        repetir.value = "";

        setTimeout(() => {
            window.location.href = "index.html";
        }, 1800);

    } catch (error) {
        console.error("Error de recuperación:", error);

        mensaje.textContent =
            "No se pudo completar la operación: " + error.message;

    } finally {
        boton.disabled = false;
    }
};

comprobarEnlaceRecuperacion();
