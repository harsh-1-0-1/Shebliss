import { MediaGrid } from '@/components/admin/MediaLibrary';

export default function MediaAdminPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-gray-900">Media library</h1>
        <p className="text-xs text-gray-500 mt-0.5">
          Every image used by products, collections, banners, blog posts, stories and pages, plus images uploaded here.
          Images you uploaded here can be deleted once nothing uses them.
        </p>
      </div>
      <MediaGrid />
    </div>
  );
}
