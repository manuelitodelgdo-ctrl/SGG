
function verUsuarios(){
    console.log(JSON.parse(localStorage.getItem("usuarios")));
    alert(JSON.stringify(JSON.parse(localStorage.getItem("usuarios"))));
}

const auth = document.getElementById("auth");
const panel = document.getElementById("panel");
const msg = document.getElementById("msg");
const saludo = document.getElementById("saludo");
const feliz = document.getElementById("feliz");

function obtenerUsuarios(){
    return JSON.parse(localStorage.getItem("usuarios") || "[]");
}

function guardarUsuarios(lista){
    localStorage.setItem("usuarios", JSON.stringify(lista));
}

function registrar(){
    const nombre = document.getElementById("regNombre").value;
    const usuario = document.getElementById("regUsuario").value;
    const correo = document.getElementById("regCorreo").value;
    const password = document.getElementById("regPass").value;

    if(!nombre || !usuario || !correo || !password){
        msg.innerHTML = "❌ Completa todos los campos";
        return;
    }

    let usuarios = obtenerUsuarios();

    if(usuarios.find(u => u.usuario === usuario)){
        msg.innerHTML = "❌ Ese usuario ya existe";
        return;
    }

    usuarios.push({
        nombre,
        usuario,
        correo,
        password
    });

    guardarUsuarios(usuarios);
    msg.innerHTML = "✅ Cuenta creada correctamente";
}

function login(){
    const usuario = document.getElementById("loginUser").value;
    const password = document.getElementById("loginPass").value;

    const usuarios = obtenerUsuarios();

    const encontrado = usuarios.find(
        u => u.usuario === usuario && u.password === password
    );

    if(!encontrado){
        msg.innerHTML = "❌ Usuario o contraseña incorrectos";
        return;
    }

    localStorage.setItem("usuarioActivo", usuario);
    mostrarPanel();
}

function mostrarPanel(){
    auth.classList.add("hidden");
    panel.classList.remove("hidden");

    const usuario = localStorage.getItem("usuarioActivo");

    saludo.innerHTML = "👋 Bienvenido, " + usuario;
    feliz.style.display = "flex";

    setTimeout(() => {
        feliz.style.display = "none";
    }, 2500);

    cargarGastos();
}

function obtenerGastos(){
    const usuario = localStorage.getItem("usuarioActivo");

    return JSON.parse(
        localStorage.getItem("gastos_" + usuario) || "[]"
    );
}

function guardarGastos(gastos){
    const usuario = localStorage.getItem("usuarioActivo");

    localStorage.setItem(
        "gastos_" + usuario,
        JSON.stringify(gastos)
    );
}

function agregarGasto(){
    const concepto = document.getElementById("concepto").value;
    const monto = document.getElementById("monto").value;
    const categoria = document.getElementById("categoria").value;

    if(!concepto || !monto){
        alert("Completa todos los campos");
        return;
    }

    let gastos = obtenerGastos();

    gastos.push({
        concepto,
        monto: Number(monto),
        categoria
    });

    guardarGastos(gastos);

    document.getElementById("concepto").value = "";
    document.getElementById("monto").value = "";

    cargarGastos();
}

function eliminarGasto(i){
    let gastos = obtenerGastos();

    gastos.splice(i, 1);

    guardarGastos(gastos);
    cargarGastos();
}

function cargarGastos(){
    const tabla = document.getElementById("tablaGastos");

    tabla.innerHTML = "";

    let gastos = obtenerGastos();
    let total = 0;

    gastos.forEach((gasto, index) => {
        total += gasto.monto;

        tabla.innerHTML += `
            <tr>
                <td>${gasto.concepto}</td>
                <td>$${gasto.monto}</td>
                <td>${gasto.categoria}</td>
                <td>
                    <button onclick="eliminarGasto(${index})"
                    style="background:red;color:white;border:none;padding:8px;border-radius:8px;cursor:pointer;">
                        🗑️
                    </button>
                </td>
            </tr>
        `;
    });

    document.getElementById("total").innerText = total;
    document.getElementById("cantidad").innerText = gastos.length;
}

function cerrarSesion(){
    localStorage.removeItem("usuarioActivo");
    location.reload();
}

document.getElementById("themeBtn").addEventListener("click", () => {
    document.body.classList.toggle("dark");

    document.getElementById("themeBtn").textContent =
        document.body.classList.contains("dark") ? "☀️" : "🌙";
});

if(localStorage.getItem("usuarioActivo")){
    mostrarPanel();
}
