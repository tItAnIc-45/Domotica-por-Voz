
const URL_MODELO = new URL(
    "./tm-my-audio-model/",
    window.location.href
).href;

const UMBRAL = 0.80;

let recognizer = null;
let escuchando = false;
let ultimoComando = "";
let ultimaDeteccion = 0;

let luzEncendida = false;
let alarmaActiva = false;
let totalComandos = 0;

const clases = [
    {
        nombre: "Ruido de fondo",
        color: "#94a3b8"
    },
    {
        nombre: "Encender",
        color: "#d9a315"
    },
    {
        nombre: "Apagar",
        color: "#47658d"
    },
    {
        nombre: "Alerta",
        color: "#dc2626"
    }
];

const btnIniciar = document.getElementById("btnIniciar");
const btnDetener = document.getElementById("btnDetener");
const btnLuz = document.getElementById("btnLuz");
const btnAlarma = document.getElementById("btnAlarma");

const estado = document.getElementById("estadoSistema");
const confianza = document.getElementById("confianza");
const conexion = document.getElementById("conexion");
const mensaje = document.getElementById("mensaje");
const historial = document.getElementById("historial");

btnIniciar.addEventListener("click", iniciarEscucha);
btnDetener.addEventListener("click", detenerEscucha);

btnLuz.addEventListener("click", () => {
    ejecutarAccion(
        luzEncendida ? "apagar" : "encender",
        null
    );
});

btnAlarma.addEventListener("click", () => {

    if (alarmaActiva) {
        alarmaActiva = false;

        actualizarDispositivos();

        registrarHistorial(
            "Manual",
            "Alarma desactivada",
            null
        );

    } else {
        ejecutarAccion("alerta", null);
    }
});

document.getElementById("btnLimpiar")
    .addEventListener("click", () => {

        historial.innerHTML = `
            <tr id="vacio">
                <td colspan="4" class="empty">
                    No hay comandos registrados.
                </td>
            </tr>
        `;

        totalComandos = 0;

        document.getElementById("contador")
            .textContent = "0";
    });

function crearMetricas() {

    const contenedor =
        document.getElementById("probabilidades");

    contenedor.innerHTML = "";

    clases.forEach((clase, i) => {

        const fila = document.createElement("div");

        fila.className = "metric";

        fila.innerHTML = `
            <div class="metric-header">
                <span>${clase.nombre}</span>

                <strong id="prob-${i}"
                    style="color:${clase.color}">
                    0.0%
                </strong>
            </div>

            <div class="progress">

                <div class="fill"
                    id="bar-${i}"
                    style="background:${clase.color}">
                </div>

            </div>
        `;

        contenedor.appendChild(fila);
    });
}

crearMetricas();

async function crearModelo() {

    const checkpointURL = URL_MODELO + "model.json";
    const metadataURL = URL_MODELO + "metadata.json";

    const rec = speechCommands.create(
        "BROWSER_FFT",
        undefined,
        checkpointURL,
        metadataURL
    );

    await rec.ensureModelLoaded();

    return rec;
}

async function iniciarEscucha() {

    if (escuchando || btnIniciar.disabled) return;

    btnIniciar.disabled = true;

    estado.textContent = "Cargando modelo...";
    confianza.textContent = "Preparando reconocimiento de audio";

    mensaje.textContent = "";

    ultimoComando = "";
    ultimaDeteccion = 0;

    try {

        if (!recognizer) {
            recognizer = await crearModelo();
        }

        const etiquetas = recognizer.wordLabels();

        escuchando = true;

        await recognizer.listen(result => {

            if (!escuchando) return;

            procesarAudio(result.scores, etiquetas);

        }, {
            includeSpectrogram: false,
            probabilityThreshold: 0,
            invokeCallbackOnNoiseAndUnknown: true,
            overlapFactor: 0.50
        });

        btnDetener.disabled = false;

        conexion.textContent = "● Micrófono activo";
        conexion.classList.add("active");

        document.getElementById("micIcon")
            .classList.add("active");

        document.getElementById("ondas")
            .classList.add("active");

        estado.textContent = "Escuchando...";
        confianza.textContent = "Pronuncia un comando";

    } catch (error) {

        escuchando = false;

        try {
            if (recognizer && recognizer.isListening()) {
                await recognizer.stopListening();
            }
        } catch (stopError) {
            console.error(stopError);
        }

        btnIniciar.disabled = false;
        btnDetener.disabled = true;

        estado.textContent = "Error de inicio";

        confianza.textContent = "Comprueba los permisos";

        mensaje.textContent =
            "No se pudo cargar el modelo o activar el micrófono.";

        console.error(error);
    }
}

function normalizar(nombre) {

    const texto = nombre.toLowerCase().trim();

    if (
        texto === "_background_noise_" ||
        texto === "background noise"
    ) {
        return "ruido de fondo";
    }

    return texto;
}

function procesarAudio(scores, etiquetas) {

    let mejorIndice = 0;

    for (let i = 0; i < etiquetas.length; i++) {

        const nombre = normalizar(etiquetas[i]);

        const indice = clases.findIndex(
            clase => normalizar(clase.nombre) === nombre
        );

        const porcentaje = scores[i] * 100;

        if (indice !== -1) {

            document.getElementById("prob-" + indice)
                .textContent = porcentaje.toFixed(1) + "%";

            document.getElementById("bar-" + indice)
                .style.width = porcentaje + "%";
        }

        if (scores[i] > scores[mejorIndice]) {
            mejorIndice = i;
        }
    }

    const comando = normalizar(etiquetas[mejorIndice]);
    const probabilidad = scores[mejorIndice];

    const comandosValidos = [
        "encender",
        "apagar",
        "alerta"
    ];

    // Ignorar ruido y predicciones débiles.

    if (
        !comandosValidos.includes(comando) ||
        probabilidad < UMBRAL
    ) {

        if (
            !comandosValidos.includes(comando) &&
            probabilidad >= UMBRAL
        ) {
            ultimoComando = "";
        }

        if (Date.now() - ultimaDeteccion > 2500) {

            estado.textContent = "Escuchando...";

            confianza.textContent =
                "Esperando un comando válido";
        }

        return;
    }

    // Evitar detecciones consecutivas del mismo comando.

    const ahora = Date.now();

    if (
        comando === ultimoComando &&
        ahora - ultimaDeteccion < 1500
    ) {
        return;
    }

    ultimoComando = comando;
    ultimaDeteccion = ahora;

    ejecutarAccion(
        comando,
        probabilidad * 100
    );
}

function ejecutarAccion(comando, porcentaje) {

    let accion = "";

    if (comando === "encender") {

        luzEncendida = true;

        accion = "Iluminación encendida";

    } else if (comando === "apagar") {

        luzEncendida = false;
        alarmaActiva = false;

        accion = "Luz apagada y alarma desactivada";

    } else if (comando === "alerta") {

        alarmaActiva = true;

        accion = "Alarma visual activada";

    } else {
        return;
    }

    actualizarDispositivos();

    if (porcentaje !== null) {

        estado.textContent =
            comando.charAt(0).toUpperCase() +
            comando.slice(1);

        confianza.textContent =
            porcentaje.toFixed(1) + "% de confianza";

        totalComandos++;

        document.getElementById("contador")
            .textContent = totalComandos;
    }

    registrarHistorial(
        porcentaje === null
            ? comando.toUpperCase() + " (manual)"
            : comando.toUpperCase(),
        accion,
        porcentaje
    );
}

function actualizarDispositivos() {

    const foco = document.getElementById("foco");

    const panelLuz =
        document.getElementById("panelLuz");

    const panelAlarma =
        document.getElementById("panelAlarma");

    foco.classList.toggle(
        "encendida",
        luzEncendida
    );

    panelLuz.classList.toggle(
        "on",
        luzEncendida
    );

    document.getElementById("estadoLuz")
        .textContent = luzEncendida
            ? "Encendida"
            : "Apagada";

    btnLuz.textContent = luzEncendida
        ? "Apagar manualmente"
        : "Encender manualmente";

    panelAlarma.classList.toggle(
        "active",
        alarmaActiva
    );

    document.getElementById("estadoAlarma")
        .textContent = alarmaActiva
            ? "Alerta activada"
            : "Desactivada";

    document.getElementById("iconAlarma")
        .textContent = alarmaActiva
            ? "!"
            : "♢";

    btnAlarma.textContent = alarmaActiva
        ? "Desactivar alerta"
        : "Activar alerta manualmente";
}

function registrarHistorial(comando, accion, porcentaje) {

    const vacio = document.getElementById("vacio");

    if (vacio) {
        vacio.remove();
    }

    const fila = document.createElement("tr");

    const hora = new Date().toLocaleTimeString("es-PE");

    const valores = [
        hora,
        comando,
        accion,
        porcentaje === null
            ? "Manual"
            : porcentaje.toFixed(1) + "%"
    ];

    valores.forEach(valor => {

        const celda = document.createElement("td");

        celda.textContent = valor;

        fila.appendChild(celda);
    });

    historial.prepend(fila);

    if (historial.rows.length > 100) {
        historial.deleteRow(historial.rows.length - 1);
    }
}

async function detenerEscucha() {

    escuchando = false;
    btnDetener.disabled = true;

    try {

        if (recognizer && recognizer.isListening()) {
            await recognizer.stopListening();
        }

    } catch (error) {

        mensaje.textContent =
            "Error al detener el micrófono.";

        console.error(error);

        if (recognizer && recognizer.isListening()) {
            escuchando = true;
            btnDetener.disabled = false;
            return;
        }
    }

    btnIniciar.disabled = false;

    conexion.textContent = "● Micrófono inactivo";
    conexion.classList.remove("active");

    document.getElementById("micIcon")
        .classList.remove("active");

    document.getElementById("ondas")
        .classList.remove("active");

    estado.textContent = "En espera";

    confianza.textContent =
        "Micrófono desactivado";

    ultimoComando = "";
    ultimaDeteccion = 0;

    crearMetricas();
}

document.addEventListener("visibilitychange", () => {

    if (document.hidden && escuchando) {
        detenerEscucha();
    }
});

actualizarDispositivos();
