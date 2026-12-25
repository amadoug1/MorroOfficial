import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import { getFresh, useStore } from "../lib/store";
import { ProductCard } from "../components/ProductCard";
import { usePageTitle } from "@/lib/usePageTitle";

export default function Shop() {
  usePageTitle("Shop");
  const [params] = useSearchParams();
  const { saleKey } = useStore();
  const collection = params.get("collection");
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const q = {};
    if (collection) q.collection = collection;
    return getFresh("/products", { params: q }, (data) => { setProducts(data); setLoading(false); }, () => setLoading(false));
  }, [collection, saleKey]);

  const title = "SHOP ALL";
  const gridCols =
    products.length === 1
      ? "grid grid-cols-1 md:grid-cols-2 gap-[15px] max-w-[840px]"
      : products.length === 3
      ? "grid grid-cols-2 md:grid-cols-3 gap-[15px]"
      : "grid grid-cols-2 md:grid-cols-4 gap-[15px]";

  return (
    <div className="px-[20px] md:px-[40px] pb-[60px] pt-[40px]" data-testid="shop-page">
      <div className="flex items-baseline justify-between pb-[15px] mb-[30px]" style={{ borderBottom: "1px solid var(--ink)" }}>
        <h1 className="font-display" style={{ fontSize: 32 }} data-testid="collection-title">{title}</h1>
        <span className="t-mono-xs" style={{ color: "var(--muted)" }} data-testid="collection-count">
          {products.length} {products.length === 1 ? "ITEM" : "ITEMS"}
        </span>
      </div>

      {loading ? (
        <div className={gridCols}>
          {[...Array(2)].map((_, i) => (
            <div key={i} style={{ aspectRatio: "4/5", background: "var(--flatlay)" }} />
          ))}
        </div>
      ) : (
        <motion.div
          className={gridCols}
          initial={{ opacity: 0, y: 15 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
        >
          {products.map((p) => (
            <ProductCard key={p.id} product={p} quickAdd />
          ))}
        </motion.div>
      )}
      {!loading && products.length === 0 && (
        <p className="t-body py-[60px] text-center" style={{ color: "var(--muted)" }} data-testid="shop-empty">
          Nothing here yet.
        </p>
      )}
    </div>
  );
}
