import Link from "next/link";
import AdminFacesClient from "@/components/AdminFacesClient";

export default function AdminFacesPage() {
  return (
    <main className="mx-auto max-w-5xl space-y-5 p-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Admin - Face Authorization</h1>
        <Link href="/dashboard" className="rounded-lg border px-3 py-2 text-sm">
          Back to Dashboard
        </Link>
      </div>
      <AdminFacesClient />
    </main>
  );
}
