import { WorldDate } from '../types';

/**
 * Lấy giờ mặc định dựa trên canh hoặc timeOfDay nếu chưa có hour
 */
export function getDefaultHour(currentDate: WorldDate): { hour: number; minute: number } {
  if (currentDate.hour !== undefined) {
    return { hour: currentDate.hour, minute: currentDate.minute ?? 0 };
  }
  
  if (currentDate.canh !== undefined) {
    // Canh 1: 7:00, Canh 2: 9:00, ..., Canh 12: 5:00
    const hour = ((currentDate.canh - 1) * 2 + 7) % 24;
    return { hour, minute: 0 };
  }

  switch (currentDate.timeOfDay) {
    case 'Sáng':
      return { hour: 7, minute: 0 };
    case 'Chiều':
      return { hour: 14, minute: 0 };
    case 'Đêm':
      return { hour: 21, minute: 0 };
    default:
      return { hour: 8, minute: 0 };
  }
}

/**
 * Xác định timeOfDay dựa trên giờ (0-23)
 */
export function getTimeOfDayFromHour(hour: number): 'Sáng' | 'Chiều' | 'Đêm' {
  if (hour >= 6 && hour < 12) {
    return 'Sáng';
  } else if (hour >= 12 && hour < 18) {
    return 'Chiều';
  } else {
    return 'Đêm';
  }
}

/**
 * Format chuỗi giờ:phút dạng HH:MM
 */
export function formatTimeString(worldDate: WorldDate): string {
  const { hour, minute } = getDefaultHour(worldDate);
  const hStr = String(hour).padStart(2, '0');
  const mStr = String(minute).padStart(2, '0');
  return `${hStr}:${mStr}`;
}

/**
 * Tịnh tiến thời gian theo số canh giờ (canh), giờ (addedHours), hoặc phút (addedMinutes) tăng thêm.
 */
export function advanceTime(
  currentDate: WorldDate, 
  addedCanh: number = 0,
  addedHours: number = 0,
  addedMinutes: number = 0
): WorldDate {
  const initial = getDefaultHour(currentDate);
  
  // Quy chuẩn chính xác: 1 canh = 2 giờ = 120 phút
  let totalMinutes = initial.minute + addedMinutes + (addedCanh * 120);
  let totalHours = initial.hour + addedHours + Math.floor(totalMinutes / 60);
  
  const newMinute = ((totalMinutes % 60) + 60) % 60;
  const daysToAdd = Math.floor(totalHours / 24);
  const newHour = ((totalHours % 24) + 24) % 24;

  const currentCanh = currentDate.canh ?? 1;
  const totalCanh = currentCanh + addedCanh;
  const newCanh = (((totalCanh - 1) % 12) + 12) % 12 + 1;

  let newDay = currentDate.day + daysToAdd;
  let newMonth = currentDate.month;
  let newYear = currentDate.year;

  // Quy ước mỗi tháng có 30 ngày
  while (newDay > 30) {
    newDay -= 30;
    newMonth += 1;
  }
  // Quy ước mỗi năm có 12 tháng
  while (newMonth > 12) {
    newMonth -= 1;
    newYear += 1;
  }

  const timeOfDay = getTimeOfDayFromHour(newHour);

  return {
    day: newDay,
    month: newMonth,
    year: newYear,
    timeOfDay,
    canh: newCanh,
    hour: newHour,
    minute: newMinute
  };
}

/**
 * Quy đổi WorldDate sang tổng số ngày tuyệt đối (chuẩn 1 năm = 12 tháng, 1 tháng = 30 ngày)
 */
export function getAbsoluteDaysFromWorldDate(date?: WorldDate): number {
  const year = Math.max(1, date?.year ?? 1);
  const month = Math.max(1, date?.month ?? 1);
  const day = Math.max(1, date?.day ?? 1);
  return ((year - 1) * 360) + ((month - 1) * 30) + day;
}

/**
 * Tính số ngày đã trôi qua giữa 2 mốc WorldDate
 */
export function getDaysBetweenWorldDates(fromDate: WorldDate, toDate: WorldDate): number {
  return Math.max(0, getAbsoluteDaysFromWorldDate(toDate) - getAbsoluteDaysFromWorldDate(fromDate));
}

/**
 * Tính số tháng tròn đã trôi qua giữa 2 mốc WorldDate (30 ngày = 1 tháng)
 */
export function getMonthsElapsedBetweenDates(fromDate: WorldDate, toDate: WorldDate): number {
  return Math.floor(getDaysBetweenWorldDates(fromDate, toDate) / 30);
}

/**
 * Cộng hoặc trừ số ngày từ một mốc WorldDate (dùng cho nội suy ngày thụ thai / dự sinh)
 */
export function addDaysToWorldDate(date: WorldDate, daysDelta: number): WorldDate {
  const baseAbs = getAbsoluteDaysFromWorldDate(date);
  const targetAbs = Math.max(1, baseAbs + Math.round(daysDelta));
  const zeroBased = targetAbs - 1;
  const year = Math.floor(zeroBased / 360) + 1;
  const remAfterYear = zeroBased % 360;
  const month = Math.floor(remAfterYear / 30) + 1;
  const day = (remAfterYear % 30) + 1;

  return {
    ...date,
    day,
    month,
    year,
  };
}

/**
 * Format ngắn gọn ngày tháng năm trong game
 */
export function formatWorldDateShort(date?: WorldDate): string {
  const day = date?.day ?? 1;
  const month = date?.month ?? 1;
  const year = date?.year ?? 1;
  return `ngày ${day} tháng ${month} năm ${year}`;
}

/**
 * Tính độ tuổi chính xác của NPC mới sinh dựa trên ngày sinh và ngày hiện tại trong game
 * (Quy ước: 1 năm = 12 tháng = 360 ngày, 1 tháng = 30 ngày)
 */
export function calculateChildAgeInfo(
  birthDate: WorldDate,
  currentDate: WorldDate
): { years: number; months: number; days: number; totalDays: number; label: string } {
  const totalDays = getDaysBetweenWorldDates(birthDate, currentDate);
  const years = Math.floor(totalDays / 360);
  const remAfterYears = totalDays % 360;
  const months = Math.floor(remAfterYears / 30);
  const days = remAfterYears % 30;

  let label = '';
  if (years >= 1 && months > 0) {
    label = `${years} tuổi ${months} tháng`;
  } else if (years >= 1) {
    label = `${years} tuổi`;
  } else if (months >= 1) {
    label = `${months} tháng tuổi`;
  } else if (days > 0) {
    label = `${days} ngày tuổi (sơ sinh)`;
  } else {
    label = `vừa mới chào đời`;
  }

  return { years, months, days, totalDays, label };
}



