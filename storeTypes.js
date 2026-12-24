import { Globe, Cloud, ShoppingBag, Smartphone, Sparkles, Watch, Shirt, Pill } from 'lucide-react'

// Each merchant picks ONE store type. It customizes the merchant dashboard AND
// the public storefront: wording, accent color, product fields and categories.
export const STORE_TYPES = [
  {
    id: 'ecommerce',
    label: 'متجر إلكتروني',
    icon: Globe,
    accent: '#38bdf8',
    tagline: 'كل ما تحتاجه يصلك حتى باب بيتك',
    productNoun: 'منتج',
    attr1: 'العلامة التجارية',
    attr2: 'مدة الضمان',
    categories: ['إلكترونيات', 'أجهزة منزلية', 'إكسسوارات', 'هدايا', 'متنوع'],
  },
  {
    id: 'digital',
    label: 'متجر رقمي',
    icon: Cloud,
    accent: '#a78bfa',
    tagline: 'تسليم فوري بعد الطلب مباشرة',
    productNoun: 'منتج رقمي',
    attr1: 'نوع التسليم (كود / رابط / ملف)',
    attr2: 'مدة الصلاحية',
    categories: ['اشتراكات', 'بطاقات شحن', 'كورسات', 'تصاميم وقوالب', 'برامج'],
  },
  {
    id: 'grocery',
    label: 'بقالة',
    icon: ShoppingBag,
    accent: '#4ade80',
    tagline: 'طازج يومياً — اطلب وصلك خلال ساعة',
    productNoun: 'صنف',
    attr1: 'الوزن / الحجم',
    attr2: 'تاريخ الانتهاء',
    categories: ['خضار وفواكه', 'ألبان وأجبان', 'مخبوزات', 'معلبات', 'مشروبات', 'منظفات'],
  },
  {
    id: 'phones',
    label: 'هواتف ذكية',
    icon: Smartphone,
    accent: '#60a5fa',
    tagline: 'أحدث الأجهزة بضمان معتمد',
    productNoun: 'جهاز',
    attr1: 'الموديل',
    attr2: 'السعة / اللون',
    categories: ['هواتف', 'أجهزة لوحية', 'سماعات', 'شواحن وكوابل', 'أغطية وحمايات'],
  },
  {
    id: 'perfumes',
    label: 'عطورات',
    icon: Sparkles,
    accent: '#f0abfc',
    tagline: 'عطور أصلية تدوم طويلاً',
    productNoun: 'عطر',
    attr1: 'الحجم (مل)',
    attr2: 'نفحات الرائحة',
    categories: ['رجالي', 'نسائي', 'عود ومباخر', 'بخاخات جسم', 'أطقم هدايا'],
  },
  {
    id: 'watches',
    label: 'ساعات',
    icon: Watch,
    accent: '#fbbf24',
    tagline: 'أناقة على معصمك',
    productNoun: 'ساعة',
    attr1: 'الماركة',
    attr2: 'نوع السوار',
    categories: ['رجالية', 'نسائية', 'ساعات ذكية', 'أطقم', 'إكسسوارات'],
  },
  {
    id: 'clothes',
    label: 'ملابس',
    icon: Shirt,
    accent: '#fb7185',
    tagline: 'إطلالتك الجديدة تبدأ من هنا',
    productNoun: 'قطعة',
    attr1: 'المقاسات المتوفرة',
    attr2: 'اللون / الخامة',
    categories: ['رجالي', 'نسائي', 'أطفال', 'أحذية', 'حقائب وإكسسوارات'],
  },
  {
    id: 'pharmacy',
    label: 'صيدلية',
    icon: Pill,
    accent: '#2dd4bf',
    tagline: 'صحتك تهمنا — استشارة وتوصيل سريع',
    productNoun: 'مستحضر',
    attr1: 'التركيز / الجرعة',
    attr2: 'الشركة المصنعة',
    categories: ['أدوية', 'مكملات وفيتامينات', 'عناية بالبشرة', 'أم وطفل', 'مستلزمات طبية'],
  },
]

export const DEFAULT_STORE_TYPE = STORE_TYPES[0]

export function getStoreType(id) {
  return STORE_TYPES.find((t) => t.id === id) || DEFAULT_STORE_TYPE
}
