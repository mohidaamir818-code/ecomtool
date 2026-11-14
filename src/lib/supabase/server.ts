import "server-only";

import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { serverEnv } from "@/lib/env";

let adminClient: SupabaseClient | null = null;

function assertServiceRoleKey(key: string): void {
  try {
    const payload = key.split(".")[1];
    if (!payload) {
      throw new Error("missing payload");
    }
    const padded = payload + "=".repeat((4 - (payload.length % 4)) % 4);
    const json = Buffer.from(
      padded.replace(/-/g, "+").replace(/_/g, "/"),
      "base64",
    ).toString("utf8");
    const role = (JSON.parse(json) as { role?: string }).role;
    if (role !== "service_role") {
      throw new Error(`jwt role is "${role ?? "unknown"}"`);
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : "invalid key";
    throw new Error(
      `SUPABASE_SERVICE_ROLE_KEY must be the service_role secret (not the anon key). ${detail}`,
    );
  }
}

export function getSupabaseAdmin(): SupabaseClient {
  if (!adminClient) {
    const serviceKey = serverEnv.supabaseServiceRoleKey();
    assertServiceRoleKey(serviceKey);

    adminClient = createClient(serverEnv.supabaseUrl(), serviceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  return adminClient;
}
