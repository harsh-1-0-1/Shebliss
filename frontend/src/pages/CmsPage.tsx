import { Link, useParams } from 'react-router-dom';
import Markdown from 'react-markdown';
import { usePublicPage } from '@/hooks/useContent';
import { APP_NAME } from '@/lib/branding';
import Spinner from '@/components/ui/Spinner';

export default function CmsPage() {
  const { slug } = useParams();
  const { data: page, isLoading, isError } = usePublicPage(slug);

  if (isLoading) return <Spinner className="py-32" />;
  if (isError || !page) {
    return (
      <div className="max-w-2xl mx-auto px-6 py-24 text-center space-y-4" style={{ backgroundColor: '#F9F8F6' }}>
        <title>{`Page not found | ${APP_NAME}`}</title>
        <h1 className="font-display text-3xl text-[#1A1A1A]">Page not found</h1>
        <p className="text-[15px] text-[#767676] font-body">This page doesn't exist or isn't published yet.</p>
        <Link to="/" className="inline-block text-[13px] font-semibold text-[#C6A15E] hover:underline">Back to the store</Link>
      </div>
    );
  }

  return (
    <article style={{ backgroundColor: '#F9F8F6' }}>
      <title>{`${page.seo_title || page.title} | ${APP_NAME}`}</title>
      {page.seo_description && <meta name="description" content={page.seo_description} />}
      <div className="max-w-3xl mx-auto px-6 sm:px-10 py-12 sm:py-16">
        <h1 className="font-display text-3xl sm:text-4xl text-[#1A1A1A] tracking-wide mb-8 pb-6 border-b border-[#EFECE6]">
          {page.title}
        </h1>
        <div className="prose max-w-none
          prose-headings:font-display prose-headings:text-[#1A1A1A] prose-headings:tracking-wide
          prose-h2:text-2xl prose-h3:text-xl
          prose-p:text-[#767676] prose-p:leading-relaxed prose-p:font-body prose-p:text-[15px]
          prose-li:text-[#767676] prose-li:font-body prose-li:text-[15px]
          prose-strong:text-[#1A1A1A]
          prose-a:text-[#C6A15E] prose-a:no-underline hover:prose-a:underline
          prose-img:border prose-img:border-[#EFECE6]"
        >
          <Markdown>{page.body}</Markdown>
        </div>
      </div>
    </article>
  );
}
