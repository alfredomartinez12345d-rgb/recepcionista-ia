"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Recarga los datos de la página cada pocos segundos (para ver citas nuevas al momento). */
export function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => {
      // No recargar si alguien está escribiendo una respuesta
      if (document.activeElement?.tagName !== "INPUT") router.refresh();
    }, seconds * 1000);
    return () => clearInterval(id);
  }, [router, seconds]);
  return null;
}
