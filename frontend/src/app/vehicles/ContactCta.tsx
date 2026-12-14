import { CONTACT_PHONE, CONTACT_ZALO } from "@seecarauto/shared";

/** Tel + Zalo contact CTA shared by vehicle empty states (S4-C07). */
export default function ContactCta() {
  return (
    <p className="mt-4 flex flex-wrap gap-3">
      <a
        href={`tel:${CONTACT_PHONE}`}
        className="rounded-sm bg-primary-600 px-4 py-2 text-sm font-semibold text-white hover:bg-primary-700 focus:outline-none focus:ring-2 focus:ring-primary-500"
      >
        Gọi {CONTACT_PHONE}
      </a>
      <a
        href={`https://zalo.me/${CONTACT_ZALO}`}
        className="rounded-sm border border-neutral-200 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-neutral-100 focus:outline-none focus:ring-2 focus:ring-primary-500"
      >
        Nhắn Zalo {CONTACT_ZALO}
      </a>
    </p>
  );
}
