-- Negocio de ejemplo (generado desde lib/store/seed.ts). El id es el que va en BUSINESS_ID.
-- Para un cliente real: copia este insert, cambia los datos y ejecútalo.
insert into businesses (id, name, kind, info, config) values (
  '00000000-0000-0000-0000-0000000000f1',
  'Fisio Ejemplo',
  'clínica de fisioterapia',
  'Dirección: Calle de Ejemplo 10, Majadahonda (a 5 minutos andando del centro). Hay parking público gratuito en la calle de al lado.
Pago: tarjeta, Bizum o efectivo, al terminar la sesión.
Bonos: 5 sesiones de fisioterapia por 200 € (válidos 6 meses).
Seguros: no trabajamos con aseguradoras, pero damos factura para que el paciente pida el reembolso a su seguro si su póliza lo cubre.
Cancelaciones: se pueden cancelar o cambiar las citas sin coste hasta 24 horas antes. Si no se avisa, se cobra la sesión.
Qué traer: ropa cómoda y, si los hay, informes médicos o pruebas (resonancias, radiografías).
Primera vez: la primera cita es siempre una valoración, en la que el fisioterapeuta evalúa el caso y ya empieza el tratamiento.
No hacemos tratamientos a domicilio.',
  '{
  "hours": [
    [
      {
        "open": "09:00",
        "close": "14:00"
      },
      {
        "open": "16:00",
        "close": "21:00"
      }
    ],
    [
      {
        "open": "09:00",
        "close": "14:00"
      },
      {
        "open": "16:00",
        "close": "21:00"
      }
    ],
    [
      {
        "open": "09:00",
        "close": "14:00"
      },
      {
        "open": "16:00",
        "close": "21:00"
      }
    ],
    [
      {
        "open": "09:00",
        "close": "14:00"
      },
      {
        "open": "16:00",
        "close": "21:00"
      }
    ],
    [
      {
        "open": "09:00",
        "close": "14:00"
      },
      {
        "open": "16:00",
        "close": "20:00"
      }
    ],
    [
      {
        "open": "10:00",
        "close": "14:00"
      }
    ],
    []
  ],
  "slot_minutes": 15,
  "min_notice_minutes": 120,
  "booking_horizon_days": 21,
  "services": [
    {
      "id": "valoracion",
      "name": "Primera valoración",
      "duration_min": 60,
      "price_eur": 50,
      "description": "Primera visita: evaluación del caso y primera sesión de tratamiento."
    },
    {
      "id": "sesion",
      "name": "Sesión de fisioterapia",
      "duration_min": 45,
      "price_eur": 45,
      "description": "Tratamiento para pacientes que ya han hecho la valoración."
    },
    {
      "id": "deportiva",
      "name": "Fisioterapia deportiva",
      "duration_min": 45,
      "price_eur": 50,
      "description": "Lesiones deportivas, sobrecargas y readaptación."
    },
    {
      "id": "suelo-pelvico",
      "name": "Suelo pélvico",
      "duration_min": 60,
      "price_eur": 55,
      "description": "Fisioterapia de suelo pélvico, embarazo y posparto."
    },
    {
      "id": "masaje",
      "name": "Masaje descontracturante",
      "duration_min": 45,
      "price_eur": 40,
      "description": "Masaje para contracturas y tensión muscular."
    },
    {
      "id": "pilates",
      "name": "Pilates terapéutico individual",
      "duration_min": 50,
      "price_eur": 40,
      "description": "Ejercicio guiado individual para espalda y postura."
    }
  ],
  "professionals": [
    {
      "id": "laura",
      "name": "Laura",
      "service_ids": [
        "valoracion",
        "sesion",
        "deportiva",
        "masaje",
        "pilates"
      ]
    },
    {
      "id": "carlos",
      "name": "Carlos",
      "service_ids": [
        "valoracion",
        "sesion",
        "deportiva",
        "masaje"
      ]
    },
    {
      "id": "marta",
      "name": "Marta",
      "service_ids": [
        "valoracion",
        "sesion",
        "suelo-pelvico",
        "pilates"
      ]
    }
  ]
}'::jsonb
);
