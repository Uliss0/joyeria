import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const search = url.searchParams.get('search') || undefined;
    const featured = url.searchParams.get('featured');
    const limit = parseInt(url.searchParams.get('limit') || '0', 10) || undefined;
    const category = url.searchParams.get('category') || undefined;
    const categoriesParam = url.searchParams.get('categories') || undefined;
    const tagsParam = url.searchParams.get('tags') || undefined;
    const sort = url.searchParams.get('sort') || undefined; // e.g., "price-asc", "price-desc", "newest"

    const where: any = { isActive: true };

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { description: { contains: search, mode: 'insensitive' } },
        { shortDescription: { contains: search, mode: 'insensitive' } },
      ];
    }

    if (featured === 'true') where.isFeatured = true;
    if (category) {
      where.category = { slug: category };
    } else if (categoriesParam) {
      const slugs = categoriesParam
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter((s) => /^[a-z0-9-]+$/.test(s))
        .slice(0, 10);
      if (slugs.length > 0) {
        where.category = { slug: { in: slugs } };
      }
    }
    if (tagsParam) {
      const tagSlugs = tagsParam
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter((s) => /^[a-z0-9-]+$/.test(s))
        .slice(0, 10);
      if (tagSlugs.length > 0) {
        where.producttoproducttag = {
          some: {
            product_tags: {
              slug: { in: tagSlugs },
            },
          },
        };
      }
    }

    const orderBy: any = [];
    if (sort === 'price-asc') orderBy.push({ price: 'asc' });
    else if (sort === 'price-desc') orderBy.push({ price: 'desc' });
    else if (sort === 'newest') orderBy.push({ createdAt: 'desc' });
    else orderBy.push({ isFeatured: 'desc' }, { createdAt: 'desc' });

    const [products, total] = await Promise.all([
      prisma.product.findMany({
        where,
        take: limit,
        orderBy,
        include: {
          images: {
            orderBy: [{ isMain: 'desc' }, { order: 'asc' }],
          },
          variants: true,
          producttoproducttag: {
            include: {
              product_tags: true,
            },
          },
          category: true,
        },
      }),
      prisma.product.count({ where }),
    ]);

    const ratingMap = new Map<string, { average: number; count: number }>();
    if (products.length > 0) {
      const ratingSummaries = await prisma.productRating.groupBy({
        by: ["productId"],
        where: { productId: { in: products.map((p) => p.id) } },
        _avg: { rating: true },
        _count: { rating: true },
      });

      ratingSummaries.forEach((summary) => {
        ratingMap.set(summary.productId, {
          average: summary._avg.rating ?? 0,
          count: summary._count.rating ?? 0,
        });
      });
    }

    const mapped = products.map((p) => ({
      id: p.id,
      name: p.name,
      slug: p.slug,
      price: Number(p.price),
      compareAtPrice: p.compareAtPrice ? Number(p.compareAtPrice) : Number(p.price),
      description: p.description || '',
      shortDescription: p.shortDescription || '',
      sku: p.sku,
      material: p.material || '',
      gender: p.gender || '',
      careInstructions: p.careInstructions || '',
      stock: p.stock,
      isFeatured: p.isFeatured,
      isNew: false,
      images: (p.images || []).map((img) => ({ id: img.id, url: img.url, alt: img.alt || '', isMain: img.isMain })),
      variants: (p.variants || []).map((v) => ({ id: v.id, name: v.name, value: v.value, stock: v.stock || 0 })),
      tags: ((p as any).producttoproducttag || [])
        .map((link: any) => link.product_tags)
        .filter(Boolean)
        .map((t: any) => ({
          name: t.name,
          slug: t.slug,
          color: t.color && t.color !== '#000' && t.color !== '#000000' ? t.color : undefined,
        })),
      category: p.category ? { name: p.category.name, slug: p.category.slug } : { name: 'Colección', slug: 'coleccion' },
      rating: ratingMap.get(p.id) ?? { average: 0, count: 0 },
      createdAt: p.createdAt?.toISOString(),
    }));

    return NextResponse.json(
      { products: mapped, total },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('GET /api/products error', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
