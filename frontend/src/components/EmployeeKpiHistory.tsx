import { useEffect, useId, useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { performanceReviewsApi, type MyPerformanceReview, type KpiRating } from '../api/performance-reviews.api';
import './employee-kpi-history.css';

const RATINGS: Record<KpiRating, string> = {
  EXCELLENT: 'Xuất sắc', GOOD: 'Tốt', AVERAGE: 'Trung bình', POOR: 'Cần cải thiện',
};

function periodLabel(period: string) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(period)
    ? `Tháng ${period.slice(5)}/${period.slice(0, 4)}` : period;
}

function dateLabel(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Chưa có ngày ghi nhận'
    : new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }).format(date);
}

type HistoryProps = {
  reviews: MyPerformanceReview[];
  loading: boolean;
  error: string;
  onRefresh: () => void;
};

export function EmployeeKpiHistoryView({ reviews, loading, error, onRefresh }: HistoryProps) {
  const headingId = useId();
  return <section className="tv4-kpi-history" aria-labelledby={headingId} aria-busy={loading}>
    <header className="tv4-kpi-heading">
      <div><h3 id={headingId}>Đánh giá của tôi</h3><p>Điểm KPI và nhận xét qua từng kỳ đánh giá.</p></div>
      <button type="button" onClick={onRefresh} disabled={loading}>
        <RefreshCw size={16} aria-hidden="true" />Làm mới
      </button>
    </header>
    {loading ? <p className="tv4-kpi-message" role="status">Đang tải lịch sử đánh giá…</p>
      : error ? <div className="tv4-kpi-message tv4-kpi-error" role="alert">
        <AlertCircle size={20} aria-hidden="true" /><div><p>{error}</p>
          <button type="button" onClick={onRefresh}>Thử lại</button></div>
      </div>
      : reviews.length === 0 ? <div className="tv4-kpi-message"><h4>Chưa có đánh giá KPI</h4>
        <p>Kết quả sẽ xuất hiện tại đây sau khi người phụ trách lưu đánh giá cho bạn.</p></div>
        : <ol className="tv4-kpi-reviews">{reviews.map((review, index) => <li key={review.id}>
          <article aria-label={`Đánh giá ${periodLabel(review.reviewPeriod)}`}>
            <div className="tv4-kpi-period"><h4>{periodLabel(review.reviewPeriod)}</h4>
              {index === 0 && <span className="tv4-kpi-latest">Kỳ gần nhất</span>}</div>
            <div className="tv4-kpi-result"><p><strong>{review.kpiScore.toLocaleString('vi-VN', { maximumFractionDigits: 2 })}</strong><span> / 100 điểm</span></p>
              <span className={`tv4-kpi-rating is-${review.ratingRank.toLowerCase()}`}>{RATINGS[review.ratingRank] || 'Chưa xếp loại'}</span></div>
            <p className="tv4-kpi-reviewer">Người đánh giá: <strong>{review.reviewer?.fullName || 'Chưa có thông tin'}</strong>
              <span> · Ghi nhận {dateLabel(review.createdAt)}</span></p>
            <div className="tv4-kpi-comment"><h5>Nhận xét của người đánh giá</h5>
              <p>{review.managerComment?.trim() || 'Chưa có nhận xét cho kỳ này.'}</p></div>
          </article>
        </li>)}</ol>}
  </section>;
}

export function EmployeeKpiHistory() {
  const [reviews, setReviews] = useState<MyPerformanceReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    performanceReviewsApi.getMyReviews(controller.signal).then(data => {
      if (active) setReviews(data);
    }).catch(() => {
      if (active) setError('Không thể tải lịch sử đánh giá. Vui lòng thử lại.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; controller.abort(); };
  }, [refreshKey]);

  return <EmployeeKpiHistoryView reviews={reviews} loading={loading} error={error}
    onRefresh={() => { setLoading(true); setError(''); setRefreshKey(value => value + 1); }} />;
}
