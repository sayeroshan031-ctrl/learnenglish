import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { useAppStore } from '@/store/useAppStore';
import { exportBackup, importBackup, previewBackup } from '@/utils/backup';
import Reminders from './Reminders';

function Dashboard() {
  const currentUser = useAppStore((s) => s.currentUser);

  const userId = currentUser?.id ?? 'guest';

  const lessons = useLiveQuery(() => db.lessons.toArray());
  const progress = useLiveQuery(
    () => db.userProgress.where('userId').equals(userId).toArray(),
    [userId]
  );

  const handleExport = async () => {
    await exportBackup();
    alert('فایل پشتیبان با موفقیت دانلود شد!');
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const preview = await previewBackup(file);
      const summary = Object.entries(preview.counts)
        .filter(([, count]) => count > 0)
        .map(([name, count]) => `• ${name}: ${count}`)
        .join('\n');
      const legacyNote = preview.legacy
        ? '\nاین فایل از قالب قدیمی است؛ زمان‌بندی فلش‌کارت‌ها به قالب جدید منتقل می‌شود. چون قالب قدیمی تنظیمات مرورگر را نداشت، پروفایل فعلی دستگاه حفظ می‌شود.'
        : '';
      const confirmed = window.confirm(
        `بازیابی اطلاعات، داده‌های فعلی برنامه را با محتوای فایل جایگزین می‌کند.\n\nتاریخ فایل: ${preview.exportedAt}\n\n${summary}${legacyNote}\n\nپیش از بازیابی، از وضعیت فعلی یک پشتیبان خودکار ساخته می‌شود. ادامه می‌دهی؟`
      );
      if (!confirmed) return;
      await importBackup(file);
      alert('بازیابی انجام شد. برنامه برای بارگذاری پروفایل و تنظیمات بازیابی‌شده دوباره باز می‌شود.');
      window.location.reload();
    } catch (err) {
      alert('خطا در بازیابی: ' + (err as Error).message);
    } finally {
      input.value = '';
    }
  };

  return (
    <div className="p-6 max-w-4xl mx-auto" dir="rtl">
      <h1 className="text-3xl font-bold mb-2 text-blue-700">
        🎓 داشبورد زبان‌یار
      </h1>
      {currentUser && (
        <p className="text-gray-600 mb-6">
          سلام <span className="font-bold">{currentUser.name}</span> 👋 خوش برگشتی!
          {' '}هدف امروزت: {currentUser.dailyGoalMinutes} دقیقه مطالعه
          <Link to="/welcome" className="text-blue-600 hover:underline ms-3 text-sm">
            ✏️ ویرایش پروفایل
          </Link>
        </p>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <div className="bg-white p-4 rounded-lg shadow">
          <h3 className="text-gray-500 text-sm">درس‌های موجود</h3>
          <p className="text-2xl font-bold">{lessons?.length || 0}</p>
        </div>
        <div className="bg-white p-4 rounded-lg shadow">
          <h3 className="text-gray-500 text-sm">پیشرفت شما</h3>
          <p className="text-2xl font-bold">{progress?.length || 0}</p>
        </div>
        <div className="bg-white p-4 rounded-lg shadow">
          <h3 className="text-gray-500 text-sm">سطح فعلی</h3>
          <p className="text-2xl font-bold">
            {currentUser?.currentLevel || '—'}
          </p>
        </div>
      </div>

      <Reminders />

      <div className="mb-6 flex gap-3">
        <Link
          to="/lessons"
          className="inline-block bg-blue-600 text-white px-5 py-3 rounded-lg hover:bg-blue-700 font-bold"
        >
          📚 مشاهدهٔ درس‌ها
        </Link>
        <Link
          to="/flashcards"
          className="inline-block bg-purple-600 text-white px-5 py-3 rounded-lg hover:bg-purple-700 font-bold"
        >
          🃏 مرور فلش‌کارت‌ها
        </Link>
      </div>

      <div className="bg-white p-4 rounded-lg shadow mb-6">
        <h2 className="text-lg font-bold mb-3">مدیریت پشتیبان</h2>
        <div className="flex gap-3">
          <button
            onClick={handleExport}
            className="bg-green-600 text-white px-4 py-2 rounded hover:bg-green-700"
          >
            ⬇️ خروجی گرفتن (Backup)
          </button>
          <label className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700 cursor-pointer">
            ⬆️ بازیابی (Restore)
            <input
              type="file"
              accept=".json"
              onChange={handleImport}
              className="hidden"
            />
          </label>
        </div>
        <p className="text-xs text-gray-500 mt-3">
          پشتیبان خودکار محلی پیش از به‌روزرسانی محتوا و حداکثر هر هفت روز ساخته می‌شود و پنج نسخهٔ آخر نگه داشته می‌شود. برای انتقال بین دستگاه‌ها، فایل پشتیبان دستی را خارج از مرورگر نگه دار.
        </p>
      </div>

      <div className="bg-blue-50 p-4 rounded-lg">
        <p className="text-sm text-blue-800">
          ✅ پایگاه داده IndexedDB راه‌اندازی شده است.
          <br />
          ✅ Zustand Store آماده است.
          <br />
          ✅ سیستم پشتیبان‌یری فعال است.
        </p>
      </div>
    </div>
  );
}

export default Dashboard;
