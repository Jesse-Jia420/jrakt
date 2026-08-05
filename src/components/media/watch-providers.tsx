import Image from "next/image";
import { tmdb, type TmdbWatchProvider } from "@/lib/tmdb";
import { tmdbImage } from "@/lib/utils";
import { getTranslations } from "next-intl/server";

function ProviderRow({
  label,
  providers,
  link,
}: {
  label: string;
  providers: TmdbWatchProvider[];
  link: string;
}) {
  if (providers.length === 0) return null;
  return (
    <div className="space-y-2">
      <p className="text-xs uppercase tracking-widest text-muted-foreground">{label}</p>
      <ul className="flex flex-wrap gap-2">
        {providers.map((p) => {
          const logo = tmdbImage(p.logo_path, "w185");
          return (
            <li key={p.provider_id}>
              <a
                href={link}
                target="_blank"
                rel="noopener noreferrer"
                title={p.provider_name}
                className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-2 py-1.5 text-sm transition-colors hover:border-primary/50 hover:bg-muted/40"
              >
                {logo ? (
                  <span className="relative h-6 w-6 overflow-hidden rounded">
                    <Image src={logo} alt="" fill sizes="24px" className="object-cover" />
                  </span>
                ) : null}
                <span>{p.provider_name}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export async function WatchProviders({
  tmdbId,
  mediaType,
  country,
}: {
  tmdbId: number;
  mediaType: "movie" | "tv";
  country: string;
}) {
  const t = await getTranslations("watchNow");
  let data;
  try {
    data = await tmdb.watchProviders(mediaType, tmdbId);
  } catch {
    return null;
  }

  const region = data.results[country] ?? data.results["US"] ?? null;
  if (!region) {
    return (
      <section>
        <h2 className="font-serif text-xl">{t("title")}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{t("unavailable")}</p>
      </section>
    );
  }

  const flatrate = region.flatrate ?? [];
  const free = region.free ?? [];
  const ads = region.ads ?? [];
  const rent = region.rent ?? [];
  const buy = region.buy ?? [];
  const hasAny = flatrate.length + free.length + ads.length + rent.length + buy.length > 0;
  if (!hasAny) {
    return (
      <section>
        <h2 className="font-serif text-xl">{t("title")}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{t("unavailable")}</p>
      </section>
    );
  }

  return (
    <section className="space-y-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-serif text-xl">{t("title")}</h2>
        <p className="text-xs text-muted-foreground">
          {t("country", { country: region === data.results[country] ? country : "US" })}
        </p>
      </div>
      <ProviderRow label={t("stream")} providers={[...flatrate, ...free, ...ads]} link={region.link} />
      <ProviderRow label={t("rent")} providers={rent} link={region.link} />
      <ProviderRow label={t("buy")} providers={buy} link={region.link} />
      <p className="text-xs text-muted-foreground">{t("source")}</p>
    </section>
  );
}
