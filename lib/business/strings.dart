import 'package:flutter/material.dart';

String bt(BuildContext context, String text) {
  if (Localizations.localeOf(context).languageCode != 'en') return text;
  final exact = businessEnglish[text];
  if (exact != null) return exact;
  var result = text;
  for (final entry in businessEnglish.entries.where((e) => e.key.length > 2).toList()..sort((a,b) => b.key.length.compareTo(a.key.length))) {
    result = result.replaceAll(entry.key, entry.value);
  }
  return result;
}

/// Resolves at build time so switching language does not discard a form or request.
class BText extends StatelessWidget {
  final String data;
  final TextStyle? style;
  final TextAlign? textAlign;
  final TextDirection? textDirection;
  final int? maxLines;
  final TextOverflow? overflow;
  final bool? softWrap;
  final String? semanticsLabel;
  const BText(this.data, {super.key, this.style, this.textAlign, this.textDirection, this.maxLines, this.overflow, this.softWrap, this.semanticsLabel});
  @override
  Widget build(BuildContext context) => Text(bt(context, data), style: style, textAlign: textAlign, textDirection: textDirection, maxLines: maxLines, overflow: overflow, softWrap: softWrap, semanticsLabel: semanticsLabel);
}

const businessEnglish = <String,String>{
  'إضافة':'Add', 'تعديل':'Edit', 'المتجر مغلق':'Store is closed', 'محجوز':'Reserved', 'غير نشط':'Inactive',
  'فاتح':'Light', 'داكن':'Dark', 'تلقائي':'System',
  'الكل':'All',
  'إغلاق':'Close', 'طلبات مكتملة':'Completed orders',
  'أضف تصنيفًا أولًا لتنظيم منتجاتك.':'Add a category first to organize your products.',
  'سعر الوحدة المتفق عليه':'Agreed unit price', 'رسوم التوصيل':'Delivery fee', 'إجمالي العرض:':'Offer total:', 'حد الخصم دون موافقة:':'Discount limit without approval:', 'المبلغ النهائي يتحقق منه الخادم.':'The server verifies the final amount.',
  'المبيعات الخاصة':'Assisted sales', 'تجهيز عرض جديد':'Create offer', 'جاهز للمشاركة':'Ready to share', 'بانتظار موافقة المشرف':'Awaiting manager approval',
  'انتهت الصلاحية':'Expired', 'بدأ العميل إتمام الطلب':'Customer started checkout', 'مدفوع':'Paid', 'مسترد':'Refunded', 'تعذر الدفع':'Payment failed',
  'ابحث باسم العميل أو الجوال':'Search customer name or phone', 'ابحث عن منتج':'Search products', 'بحث المنتجات':'Find products', 'بحث':'Search',
  'جهّز أول عرض للعميل بالسعر المتفق عليه.':'Create your first customer offer at the agreed price.', 'عرض العميل':'Customer offer',
  'تعديل السعر وطريقة الدفع':'Edit price and payment method', 'اعتماد العرض':'Approve offer', 'إلغاء العرض':'Cancel offer', 'إلغاء العرض؟':'Cancel this offer?',
  'سيتوقف رابط هذا العرض عن استقبال الطلبات.':'This offer link will stop accepting orders.', 'اعتماد السعر المتفق عليه؟':'Approve the agreed price?',
  'مشاركة رابط العميل':'Share customer link', 'الرابط غير متاح حاليًا. حدّث العرض.':'Link is currently unavailable. Refresh the offer.',
  'يراجع العميل العرض ويكمل بياناته والدفع من الرابط.':'The customer reviews the offer, enters their details and pays through the link.',
  'الدفع عند الاستلام':'Cash on delivery', 'عند الاستلام':'Cash on delivery', 'دفع إلكتروني':'Online payment', 'استلام من المتجر':'Store pickup', 'توصيل للعميل':'Customer delivery',
  'اسم العميل':'Customer name', 'جوال العميل مع رمز الدولة':'Customer phone with country code', 'طريقة الدفع':'Payment method', 'طريقة التسليم':'Delivery method',
  'صلاحية الرابط بالساعات':'Link expiry in hours', 'من ساعة إلى 720 ساعة':'From 1 to 720 hours', 'ملاحظات الطلب (اختياري)':'Order notes (optional)',
  'حفظ العرض ومراجعة الرابط':'Save offer and review link', 'تعديل العرض':'Edit offer', 'المنتج مضاف بالفعل؛ عدّل كميته.':'Product already added; edit its quantity.',
  'الكمية':'Quantity', 'حذف المنتج':'Remove product', 'الكمية من 1 إلى 10000':'Quantity must be from 1 to 10000', 'لا توجد منتجات مطابقة.':'No matching products.',
  'أدخل اسم العميل من 2 إلى 120 حرفًا':'Customer name must be 2 to 120 characters', 'أدخل رقمًا صحيحًا مع رمز الدولة':'Enter a valid phone number with country code',
  'أدخل مبلغًا صحيحًا بمنزلتين كحد أقصى':'Enter a valid amount with up to two decimal places', 'أضف منتجًا واحدًا على الأقل.':'Add at least one product.',
  'راجع جوال العميل مع رمز الدولة.':'Check the customer phone and country code.', 'راجع رسوم التوصيل.':'Check the delivery fee.',
  'صلاحية العرض من ساعة إلى 720 ساعة.':'Offer expiry must be from 1 to 720 hours.', 'اختصر الملاحظات إلى 1000 حرف.':'Keep notes within 1000 characters.',
  'الدفع الإلكتروني غير جاهز في هذا المتجر؛ لن يتمكن العميل من الدفع حتى تفعيله.':'Online payments are not ready for this store. Activate them before the customer can pay.',
  'راجع قائمة العروض قبل إنشاء عرض آخر. إعادة المحاولة تستخدم نفس الطلب.':'Check the offers list before creating another offer. Retry uses the same request.',
  'إعادة التحقق من نفس الطلب':'Recheck the same request', 'التجهيز والشحن':'Fulfillment & shipping', 'قبول الطلب':'Accept order',
  'رفض الطلب':'Reject order', 'بدء التجهيز':'Start preparing', 'جاهز للتسليم':'Ready for handover', 'تأكيد التسليم':'Confirm delivery',
  'إلغاء الطلب':'Cancel order', 'اختيار شركة الشحن':'Choose shipping company', 'إصدار الشحنة':'Create shipment', 'إصدار شحنة لدى الشركة؟':'Create shipment with this company?',
  'جارٍ إصدار الشحنة':'Creating shipment', 'طباعة بوليصة الشركة':'Print carrier waybill', 'طباعة البوليصة متاحة داخل تطبيق أندرويد.':'Waybill printing is available in the Android app.',
  'تحديث الشحن والحالات':'Refresh shipment & status', 'سجل حالات الطلب':'Order status history', 'سيتم تحديث حالة الطلب في المتجر.':'The store order status will be updated.',
  'هذه تكلفة شركة الشحن على المتجر. مبلغ العميل يبقى حسب الطلب المتفق عليه.':'This is the carrier cost to the store. The agreed customer delivery charge stays unchanged.',
  'لا توجد شركة مفعلة تغطي عنوان هذا الطلب. راجع ربط الشركات والعنوان.':'No enabled carrier covers this address. Check carrier connections and the address.',
  'بانتظار التأكيد':'Awaiting confirmation', 'مؤكد':'Confirmed', 'تم تعيين المندوب':'Driver assigned', 'استلمت الشركة الشحنة':'Carrier collected',
  'الشحنة في الطريق':'In transit', 'خرجت للتسليم':'Out for delivery', 'تعذر التسليم':'Delivery failed', 'تم الإرجاع':'Returned', 'ملغاة':'Cancelled',
  'تأكيد':'Confirm', 'رجوع':'Back', 'تحديث':'Refresh', 'تم نسخ الرابط':'Link copied', 'تم نسخ رسالة العميل والرابط':'Customer message and link copied',
  'تعذر فتح الرابط. حاول مجددًا.':'Unable to open the link. Please try again.', 'تعذر فتح الطباعة.':'Unable to open printing.', 'تعذرت المشاركة. حاول مجددًا.':'Sharing failed. Please try again.',
  'وصلة للأعمال':'Wasla Business', 'الرئيسية':'Home', 'الطلبات':'Orders', 'المبيعات':'Sales', 'حسابي':'Account',
  'إدارة وصلة':'Wasla team', 'التجار':'Merchants', 'قائمة المتجر':'Store menu', 'إدارة متجرك':'Manage your store',
  'ملخص العمل':'Business overview', 'نظرة على متجرك':'Your store at a glance', 'إجراءات سريعة':'Quick actions',
  'طلبات جديدة':'New orders', 'تحت التجهيز':'In progress', 'آخر الطلبات':'Recent orders', 'عرض الكل':'View all',
  'منتج جديد':'New product', 'عرض بيع جديد':'New offer', 'زيارة المتجر':'View store', 'المنتجات':'Products',
  'التصنيفات':'Categories', 'المخزون':'Inventory', 'العملاء':'Customers', 'المالية':'Finance', 'تخصيص المتجر':'Store design',
  'إعدادات المتجر':'Store settings', 'الشحن والتوصيل':'Shipping & delivery', 'فريق العمل':'Team', 'التسويق':'Marketing',
  'الدعم والمساعدة':'Help & support', 'الأدوات المتقدمة':'Advanced tools', 'المظهر واللغة':'Appearance & language',
  'الوضع الفاتح':'Light', 'الوضع الداكن':'Dark', 'حسب الجهاز':'System', 'اللغة':'Language', 'المظهر':'Appearance',
  'تسجيل الدخول':'Sign in', 'جارٍ تسجيل الدخول…':'Signing in…', 'كلمة المرور':'Password',
  'نسيت كلمة المرور؟':'Forgot password?', 'استعادة كلمة المرور':'Reset password', 'إرسال رابط الاستعادة':'Send reset link',
  'إذا كان الحساب موجودًا، ستصلك تعليمات الاستعادة على البريد.':'If the account exists, recovery instructions will be emailed to you.',
  'البريد الإلكتروني أو رقم الجوال':'Email or phone number', 'البريد الإلكتروني':'Email', 'أدخل بيانات حسابك':'Enter your account details',
  'أدخل كلمة المرور':'Enter your password', 'أدر متجرك وتابع عملك من مكان واحد':'Your store and team, in one place',
  'إظهار كلمة المرور':'Show password', 'إخفاء كلمة المرور':'Hide password', 'تسجيل الخروج':'Sign out',
  'اختر جهة العمل':'Choose workspace', 'صاحب المتجر':'Store owner', 'فريق المتجر':'Store team', 'فريق وصلة':'Wasla team',
  'مرحبًا':'Hello', 'اختر المتجر أو إدارة وصلة للمتابعة.':'Choose your store or Wasla workspace to continue.',
  'تغيير جهة العمل':'Switch workspace', 'خدمة العملاء عبر واتساب':'WhatsApp support', 'سياسة الخصوصية':'Privacy policy',
  'طلب حذف الحساب والبيانات':'Request account and data deletion', 'إعادة المحاولة':'Try again', 'عرض المزيد':'Load more',
  'لا توجد نتائج حاليًا.':'No results yet.', 'لا توجد إحصاءات متاحة لصلاحيات حسابك.':'No overview is available for your role.',
  'اسحب للأسفل لتحديث البيانات':'Pull down to refresh', 'ابحث عن متجر':'Search stores', 'ابحث برقم الطلب أو اسم العميل':'Search orders or customers',
  'تفاصيل الطلب':'Order details', 'جديد':'New', 'مقبول':'Accepted', 'قيد التجهيز':'Preparing', 'جاهز':'Ready',
  'خرج للتوصيل':'Out for delivery', 'تم التسليم':'Delivered', 'ملغي':'Cancelled', 'مرفوض':'Rejected', 'مرتجع':'Returned',
  'قيد المتابعة':'In progress', 'فعال':'Active', 'عميل':'Customer', 'رقم الطلب':'Order number', 'رقم الجوال':'Phone number',
  'الكمية:':'Quantity:', 'الإجمالي:':'Total:', 'ملاحظات الطلب:':'Order notes:', 'حفظ':'Save', 'إلغاء':'Cancel', 'تم الحفظ':'Saved',
  'جارٍ الحفظ…':'Saving…', 'الاسم':'Name', 'الوصف':'Description', 'السعر':'Price', 'سعر المقارنة':'Compare-at price',
  'الرمز المرجعي SKU':'SKU', 'التصنيف':'Category', 'نشط في المتجر':'Visible in store', 'منتج مميز':'Featured product',
  'إضافة منتج':'Add product', 'تعديل المنتج':'Edit product', 'إضافة تصنيف':'Add category', 'تعديل التصنيف':'Edit category',
  'اختر تصنيفًا':'Choose a category', 'أدخل قيمة صحيحة':'Enter a valid value', 'أدخل اسمًا من حرفين على الأقل':'Enter at least two characters',
  'صورة المنتج':'Product image', 'اختيار صورة':'Choose image', 'إزالة الصورة':'Remove image', 'إضافة صورة أخرى':'Add another image',
  'ابحث في المنتجات':'Search products', 'ابحث في العملاء':'Search customers', 'إضافة عميل':'Add customer', 'تعديل العميل':'Edit customer',
  'ملاحظات':'Notes', 'تعديل المخزون':'Adjust inventory', 'التغيير في الكمية':'Quantity change', 'سبب التعديل':'Reason',
  'كمية متاحة':'Available stock', 'تتبع المخزون':'Track inventory', 'حد التنبيه':'Low-stock threshold',
  'اسم المتجر':'Store name', 'جوال المتجر':'Store phone', 'عنوان المتجر':'Store address', 'نص الترحيب':'Welcome message',
  'المتجر مفتوح':'Store is open', 'إتاحة التوصيل':'Enable delivery', 'إتاحة الاستلام':'Enable pickup', 'الحد الأدنى للطلب':'Minimum order',
  'اللون الأساسي':'Primary color', 'لون التمييز':'Accent color', 'معاينة المتجر':'Preview store', 'إجمالي المبيعات المكتملة':'Completed sales',
  'مبيعات هذا الشهر':'Sales this month', 'صافي تقديري':'Estimated net', 'عمولة تقديرية':'Estimated commission',
  'الحركات المالية':'Transactions', 'التسويات':'Settlements', 'المبالغ التقديرية ليست رصيدًا متاحًا للسحب.':'Estimates are not an available withdrawal balance.',
  'لا توجد حركات مالية.':'No transactions yet.', 'لا توجد تسويات.':'No settlements yet.', 'فتح الأدوات المتقدمة':'Open advanced tools',
  'تُفتح هذه الأدوات في موقع وصلة الآمن، وقد تحتاج تسجيل الدخول.':'These tools open on the secure Wasla website and may require sign-in.',
  'هذه الميزة تحتاج ترقية الباقة':'This feature needs a plan upgrade', 'راجع باقتك':'View your plan',
  'المبيعات الخاصة متاحة في باقة أعمال.':'Assisted sales are available on the Business plan.',
  'بيانات الدخول غير صحيحة.':'Incorrect login details.', 'تعذر الاتصال. تحقق من الإنترنت وحاول مجددًا.':'Unable to connect. Check your internet connection and try again.',
  'تعذر تسجيل الدخول. حاول مجددًا.':'Unable to sign in. Please try again.', 'راجع البيانات المدخلة.':'Check the entered details.',
};
