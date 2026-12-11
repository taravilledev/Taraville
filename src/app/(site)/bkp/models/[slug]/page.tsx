import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getHouseModel, getHouseModels } from "@/lib/site/house-models";
import { mediaUrl } from "@/lib/site/media";
import { describe, siteOrigin } from "@/lib/site/seo";
import { sitePath } from "@/lib/site/site-path";
import { ContactActions } from "../../_components/contact-actions";
import { ModelPlans } from "../../_components/model-plans";
import { ModelSpecs } from "../../_components/model-specs";

type Props = { params: Promise<{ slug: string }> };

// Params are read at the top, which dev's instant-navigation check flags; a public page does not need instant navigation.
// shortcut: an unknown or hidden slug answers 200 + noindex (Cache Components sends the shell first; docs: loading.md "Status codes") — a real 404 needs a slug check in Proxy.
export const instant = false;

// Cache Components needs at least one param; the placeholder resolves to notFound() below (docs: generate-static-params, "With Cache Components").
export async function generateStaticParams() {
  const models = await getHouseModels();
  return models.length > 0 ? models.map(({ slug }) => ({ slug })) : [{ slug: "__placeholder__" }];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const model = await getHouseModel((await params).slug);
  if (!model) return {};
  const description = model.tagline || (model.description ? describe(model.description) : undefined);
  return {
    title: model.name, description,
    ...(siteOrigin() && { alternates: { canonical: sitePath(`/models/${model.slug}`) } }),
    openGraph: { title: model.name, description, type: "website", locale: "th_TH", ...(model.hero && { images: [mediaUrl(model.hero.path)] }) },
  };
}

export default async function ModelPage({ params }: Props) {
  const model = await getHouseModel((await params).slug);
  if (!model) notFound();
  const images = model.images ?? [];
  const gallery = images.filter(image => image.kind === "gallery");
  const plans = images.filter(image => image.kind === "plan");
  const highlights = model.highlights ?? [];
  return (
    <div className="section-pad">
      <div className="wrap">
        <nav className="catalog-path" aria-label="เส้นทางหน้า">
          <Link href={sitePath("/")}>หน้าแรก</Link><span aria-hidden="true">/</span>
          <Link href={sitePath("/models")}>แบบบ้าน</Link><span aria-hidden="true">/</span>
          <span aria-current="page">{model.name}</span>
        </nav>
        <div className="model-overview">
          {model.hero && (
            <figure className="model-photo">
              <Image src={mediaUrl(model.hero.path)} alt={model.hero.alt || model.name} width={1448} height={1086} sizes="(max-width: 740px) 100vw, 60vw" preload />
              {model.hero.caption && <figcaption>{model.hero.caption}</figcaption>}
            </figure>
          )}
          <section aria-labelledby="model-heading">
            <p className="home-type">{model.series ? `${model.code} · ${model.series}` : model.code}</p>
            <h1 className="catalog-title" id="model-heading">{model.name}</h1>
            {model.tagline && <p>{model.tagline}</p>}
            {model.description && <p>{model.description}</p>}
            <ModelSpecs model={model} />
          </section>
        </div>
        {highlights.length > 0 && (
          <section className="model-features" aria-labelledby="features-heading">
            <h2 id="features-heading">จุดเด่นของแบบบ้าน</h2>
            <ul>{highlights.map(item => <li key={item}>{item}</li>)}</ul>
          </section>
        )}
        {gallery.length > 0 && (
          <section className="model-features" aria-labelledby="gallery-heading">
            <h2 id="gallery-heading">ภาพบ้านเพิ่มเติม</h2>
            <div className="model-gallery">
              {gallery.map(image => (
                <figure key={image.path} className="model-photo">
                  <Image src={mediaUrl(image.path)} alt={image.alt || `${model.name} ${image.caption ?? ""}`.trim()} width={1448} height={1086} sizes="(max-width: 740px) 100vw, 50vw" />
                  {image.caption && <figcaption>{image.caption}</figcaption>}
                </figure>
              ))}
            </div>
          </section>
        )}
        <ModelPlans name={model.name} plans={plans} />
        <section className="model-consult" aria-labelledby="consult-heading">
          <h2 id="consult-heading">ปรึกษาเรื่องแบบบ้านนี้</h2>
          <p>คุยกับทีมงานเรื่องแบบบ้าน ขนาดที่ดิน และงบประมาณของคุณ</p>
          <ContactActions callbackHref={`${sitePath("/contact")}?model=${encodeURIComponent(model.code)}`} />
        </section>
        <p className="catalog-footer"><Link href={sitePath("/models")}>← กลับไปดูแบบบ้านทั้งหมด</Link></p>
      </div>
    </div>
  );
}
