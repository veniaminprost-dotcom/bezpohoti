export default function Art({
  name,
  className = "",
  priority = false,
}: {
  name: "cover" | "hands";
  className?: string;
  priority?: boolean;
}) {
  return (
    <picture>
      <source
        type="image/avif"
        srcSet={`/art/${name}-480.avif 480w, /art/${name}-960.avif 960w, /art/${name}-1536.avif 1536w`}
        sizes={
          name === "cover"
            ? "(max-width: 700px) 230px, 390px"
            : "(max-width: 800px) 88vw, 780px"
        }
      />
      <img
        className={className}
        src={`/art/${name}-960.webp`}
        srcSet={`/art/${name}-480.webp 480w, /art/${name}-960.webp 960w, /art/${name}-1536.webp 1536w`}
        sizes={
          name === "cover"
            ? "(max-width: 700px) 230px, 390px"
            : "(max-width: 800px) 88vw, 780px"
        }
        width={name === "cover" ? 1024 : 1536}
        height={name === "cover" ? 1536 : 1024}
        alt={
          name === "cover"
            ? "Обложка повести «Без похоти»"
            : "Руки, связанные золотистой верёвкой"
        }
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
      />
    </picture>
  );
}
