import { NextResponse, type NextRequest } from "next/server";

// Protege el panel y el simulador con usuario y contraseña (HTTP Basic).
// El webhook de WhatsApp queda fuera: lo protege la firma de Meta.
// Es una protección sencilla para el piloto; el siguiente paso es login por
// profesor con Supabase Auth.

export function proxy(request: NextRequest) {
  const password = process.env.PANEL_PASSWORD;
  if (!password) {
    if (process.env.NODE_ENV === "production") {
      return new NextResponse("Falta configurar PANEL_PASSWORD.", { status: 503 });
    }
    return NextResponse.next();
  }

  const header = request.headers.get("authorization");
  if (header?.startsWith("Basic ")) {
    const decoded = atob(header.slice(6));
    const sep = decoded.indexOf(":");
    const user = decoded.slice(0, sep);
    const pass = decoded.slice(sep + 1);
    if (sep > 0 && user === (process.env.PANEL_USER || "coordinacion") && pass === password) {
      return NextResponse.next();
    }
  }
  return new NextResponse("Acceso restringido", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Panel academia", charset="UTF-8"' },
  });
}

export const config = {
  matcher: ["/((?!api/whatsapp|_next/static|_next/image|favicon.ico).*)"],
};
