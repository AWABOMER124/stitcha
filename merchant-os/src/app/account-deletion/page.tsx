import Link from 'next/link';
export const metadata = { title: 'طلب حذف الحساب والبيانات | وصلة للأعمال', description: 'كيفية طلب حذف حساب وصلة للأعمال والبيانات المرتبطة به.' };
const message = encodeURIComponent('أرغب في طلب حذف حسابي والبيانات المرتبطة به من وصلة للأعمال.');
export default function AccountDeletionPage() {
 return <main dir="rtl" className="min-h-screen bg-slate-50 px-5 py-12 text-slate-900"><article className="mx-auto max-w-2xl rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
  <p className="font-bold text-teal-700">وصلة للأعمال</p><h1 className="mt-4 text-3xl font-black">طلب حذف الحساب والبيانات</h1>
  <p className="mt-5 leading-8">يمكن لصاحب الحساب أو الشخص المخوّل طلب حذف حسابه والبيانات المرتبطة به عبر خدمة عملاء وصلة، حتى إذا لم يعد التطبيق مثبتًا على جهازه.</p>
  <ol className="mt-6 list-inside list-decimal space-y-3 leading-8"><li>ابدأ الطلب من زر التواصل أدناه، واذكر أنك تطلب حذف الحساب والبيانات.</li><li>اذكر البريد أو رقم الجوال المسجّل واسم المتجر. لا ترسل كلمة المرور أو رموز الدخول أو بيانات البطاقة.</li><li>يتحقق فريق الدعم من ملكية الحساب والصلاحية، ثم يوضح نطاق الحذف والبيانات التي يلزم الاحتفاظ بها قبل تنفيذ الطلب.</li></ol>
  <a href={`https://wa.me/249915970000?text=${message}`} className="mt-8 flex min-h-12 items-center justify-center rounded-xl bg-teal-700 px-5 py-3 font-bold text-white" rel="noopener noreferrer">طلب الحذف عبر خدمة العملاء</a>
  <p className="mt-5 text-sm leading-7 text-slate-600">قد تتطلب الفواتير والمعاملات والطلبات القائمة وسجلات منع الاحتيال الاحتفاظ ببعض البيانات وفق الالتزامات المنطبقة. يوضح الدعم ما ينطبق على طلبك، ويقتصر الاحتفاظ على البيانات اللازمة. حذف عضوية موظف لا يعني حذف متجر صاحبه أو بيانات العملاء التابعة له.</p>
  <Link href="/privacy" className="mt-6 inline-flex min-h-11 items-center font-bold text-teal-700">سياسة الخصوصية</Link>
 </article></main>;
}
