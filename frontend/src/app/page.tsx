import Link from "next/link";
import {
  CONTACT_PHONE,
  PUBLIC_ROUTES,
  SITE_NAME,
  SITE_TAGLINE,
} from "@seecarauto/shared";
import VehicleSelector from "../components/vehicles/VehicleSelector";

/**
 * Homepage (M04-07 Step 4, S4-C01 / PD-M07-06): real vehicle selector
 * + CTA. The M00 placeholder and its example/fake links are gone —
 * every link here points at a route that exists.
 */
export default function Home() {
  return (
    <main className="mx-auto min-h-screen max-w-5xl px-4 py-12">
      <header className="mb-10">
        <p className="text-sm font-semibold uppercase tracking-wide text-blue-700">
          {SITE_NAME}
        </p>
        <h1 className="mt-2 text-3xl font-bold text-slate-900 sm:text-4xl">
          {SITE_TAGLINE}
        </h1>
        <p className="mt-3 max-w-2xl text-slate-600">
          Chọn hãng xe, dòng xe và năm xe để xem phụ tùng phù hợp theo dữ
          liệu cửa hàng đã gắn, hoặc tìm theo tên phụ tùng, mã SKU, mã OEM ở
          ô tìm kiếm phía trên.
        </p>
        <p className="mt-3 text-sm text-slate-600">
          Liên hệ: SĐT/Zalo{" "}
          <a
            className="font-semibold text-blue-700 underline"
            href={`tel:${CONTACT_PHONE}`}
          >
            {CONTACT_PHONE}
          </a>
        </p>
      </header>

      <section
        aria-labelledby="home-vehicle-selector"
        className="rounded-sm border border-neutral-200 bg-white p-6"
      >
        <h2
          id="home-vehicle-selector"
          className="text-xl font-semibold text-slate-900"
        >
          Tìm phụ tùng theo xe
        </h2>
        <div className="mt-4">
          <VehicleSelector />
        </div>
        <p className="mt-6 text-sm text-slate-600">
          Chưa biết năm xe?{" "}
          <Link
            href={PUBLIC_ROUTES.vehicles}
            className="font-semibold text-blue-700 underline"
          >
            Xem phụ tùng theo hãng xe
          </Link>{" "}
          hoặc nhắn Zalo{" "}
          <a
            className="font-semibold text-blue-700 underline"
            href={`https://zalo.me/${CONTACT_PHONE}`}
          >
            {CONTACT_PHONE}
          </a>{" "}
          để được hỗ trợ.
        </p>
      </section>
    </main>
  );
}
