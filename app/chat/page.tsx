import { connection } from "next/server";
import { getStore, panelBusinessId } from "@/lib/store";
import { DEMO_CLIENT } from "@/lib/store/seed";
import { WhatsAppSimulator } from "./simulator";

export default async function ChatPage() {
  await connection();
  const business = await getStore().getBusiness(panelBusinessId());
  return (
    <WhatsAppSimulator
      businessName={business?.name ?? "Negocio"}
      demoClient={DEMO_CLIENT}
    />
  );
}
