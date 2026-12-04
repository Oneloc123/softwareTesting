\# Software Testing Project — Group 12



\## 1. Project Overview



Group 12 kiểm thử chức năng của Horilla HRMS bằng Playwright. Dự án dùng chung cấu hình trình duyệt, dữ liệu thử và báo cáo cho năm thành viên. Có thể chạy theo thành viên, theo mã test case hoặc chạy chung bằng một lệnh.



Dự án đăng ký \*\*426 ca nghiệp vụ\*\* và \*\*2 bước thiết lập phiên đăng nhập\*\*. Với URL demo, cấu hình chọn \*\*415 ca nghiệp vụ\*\* trước khi từng ca kiểm tra điều kiện chạy. Bộ \*\*14 ca tái kiểm defect của Nam\*\* dùng cấu hình riêng.



\## 2. Website được kiểm thử



\[Horilla HRMS Demo](https://hr.demo.horilla.com/) là hệ thống quản lý nhân sự. Phạm vi kiểm thử gồm tuyển dụng, nhân viên, chấm công, nghỉ phép, ca làm, phụ cấp, tài sản, họp đánh giá, dự án và cấu hình ticket.



\## 3. Danh sách thành viên



| Thành viên | Thư mục trong `tests/test-scripts/` | Phạm vi phụ trách | Số ca |

| --- | --- | --- | ---: |

| Lại Thị Hoa | `23130111\_LaiThiHoa` | Employees, Payroll Allowances, Leave Requests | 124 |

| Đoàn Ngọc Ánh | `23130175\_DoanNgocAnh` | Attendance, Onboarding, Offboarding | 33 |

| Trần Bửu Lộc | `23130175\_TranBuuLoc` | Scheduled Interviews, Rotating Shift Assign, Shift Requests | 80 |

| Đặng Hoài Nam | `23130197\_DangHoaiNam` | Recruitment Candidates, Assets, Performance Meetings | 105 |

| Nguyễn Đình Hiếu | `23130197\_NguyenDinhHieu` | Bonus Points, Projects, Tickets Configuration | 84 |



\## 4. Công nghệ và công cụ



\- \*\*Node.js 22 trở lên\*\* và \*\*npm\*\* để cài đặt và chạy dự án.

\- \*\*Playwright Test 1.64.1\*\* và \*\*Chromium\*\* để tự động hóa kiểm thử giao diện.

\- \*\*JavaScript\*\* và \*\*TypeScript\*\* cho test script, fixture và page object.

\- \*\*GitHub\*\* để quản lý mã nguồn. \*\*Google Sheets\*\* và \*\*Google Drive\*\* để quản lý test case, defect, báo cáo và minh chứng.



\## 5. Cấu trúc thư mục



```text

Allcode/

├── tests/

│   └── test-scripts/

│       ├── 23130111\_LaiThiHoa/

│       ├── 23130175\_DoanNgocAnh/

│       ├── 23130175\_TranBuuLoc/

│       ├── 23130197\_DangHoaiNam/

│       └── 23130197\_NguyenDinhHieu/

├── test-data/                    # Dữ liệu mẫu và danh mục ca

├── scripts/                      # Reporter tổng hợp minh chứng của nhóm

├── reports/                      # Báo cáo và log sinh ra khi chạy

├── screenshots/                  # Ảnh theo RUN\_ID và mã ca của Nam

├── playwright.config.ts          # Cấu hình chạy chung

├── defect.playwright.config.ts   # Cấu hình tái kiểm defect của Nam

├── .env.example                  # Mẫu cấu hình cục bộ

├── package.json                  # Các lệnh npm

├── package-lock.json

└── group12.txt                   # Các liên kết bàn giao

```



\## 6. Cài đặt và cấu hình



Mở PowerShell tại thư mục `Allcode` có `package.json`. Dùng các lệnh sau để cài thư viện và Chromium lần đầu.



```powershell

npm ci

npx playwright install chromium

npm run typecheck

```



Đặt các biến môi trường trong cửa sổ PowerShell dùng để chạy test.



```powershell

$env:BASE\_URL = 'https://hr.demo.horilla.com'

$env:PLAYWRIGHT\_CHANNEL = 'chromium'

$env:HEADLESS = 'true'

$env:WORKERS = '1'

$env:RETRIES = '0'

$env:ALLOW\_MUTATIONS = 'true'

$env:GROUP12\_VIDEO = 'off'

```



\- `WORKERS=1` phục vụ tài khoản và dữ liệu demo dùng chung. `ALLOW\_MUTATIONS=true` bật các ca `@write` của Nam. Biến này chỉ điều khiển bộ ca của Nam.

\- `GROUP12\_VIDEO=off` tắt quay video cho lượt chạy chung. Bỏ biến này bằng `Remove-Item Env:GROUP12\_VIDEO` nếu cần ghi video.

\- Các bước đăng nhập dùng tài khoản demo mặc định. Nếu cần tài khoản khác cho bước đăng nhập của Nam và Ánh, có thể sao chép `.env.example` thành `.env` và đặt `USERNAME` / `PASSWORD`, hoặc đặt `HORILLA\_USERNAME` / `HORILLA\_PASSWORD` trong PowerShell. Bước đăng nhập của Hiếu đọc `ADMIN\_USER` / `ADMIN\_PASS`.

\- Dùng một `RUN\_ID` mới cho mỗi lượt chạy để giữ riêng báo cáo. Nếu bỏ biến này, Playwright tự tạo mã. Giữ `.env` và dữ liệu phiên đăng nhập trên máy chạy test.



\## 7. Chạy Test Scripts theo thành viên



| Thành viên | Lệnh PowerShell |

| --- | --- |

| Lại Thị Hoa | `npm run test:hoa` |

| Đoàn Ngọc Ánh | `npm run test:anh` |

| Trần Bửu Lộc | `npm run test:loc` |

| Đặng Hoài Nam | `npm run test:nam` |

| Nguyễn Đình Hiếu | `npm run test:hieu` |



Để chạy lại `CAN-V2-20` của Nam, tạo mã lượt chạy và lọc theo mã ca.



```powershell

$env:RUN\_ID = "NAM\_$(Get-Date -Format 'yyyyMMdd\_HHmmssfff')"

npm run test:nam -- --grep 'CAN-V2-20'

```



Dùng `npm run test:smoke` để kiểm tra nhanh các ca có thẻ `@smoke`. Dùng `npm run test:defects` để chạy bộ tái kiểm defect của Nam. Với bộ defect, đặt `DEFECT\_VIDEO=false` nếu chỉ cần ảnh và log.



\## 8. Chạy toàn bộ Test Suite



Sau khi thiết lập môi trường theo mục 6, liệt kê các ca và bắt đầu lượt chạy chung.



```powershell

npm run test:list

$env:RUN\_ID = "GROUP12\_$(Get-Date -Format 'yyyyMMdd\_HHmmssfff')"

npm test

```



`npm run test:list` liệt kê các ca được chọn mà không thực thi. Khi chạy trên demo dùng chung, cấu hình bỏ qua một số ca tác động đến tài khoản, cấu hình hoặc dữ liệu dùng chung. Một số ca cũng có thể bị `Skipped` nếu thiếu dữ liệu hoặc tài khoản theo vai trò. Xem lý do trong kết quả từng ca.



Đặt `GROUP12\_INVENTORY=1` để liệt kê toàn bộ ca đã đăng ký.



```powershell

$env:GROUP12\_INVENTORY = '1'

npm run test:list

Remove-Item Env:GROUP12\_INVENTORY

```



\## 9. Test Reports và Screenshots



Sau khi chạy, mở báo cáo HTML trong cùng cửa sổ PowerShell.



```powershell

npx playwright show-report "reports/playwright-report/$env:RUN\_ID"

```



| Nội dung | Vị trí |

| --- | --- |

| Báo cáo HTML theo thành viên và test case | `reports/playwright-report/<RUN\_ID>/index.html` |

| Kết quả Playwright | `reports/test-results/<RUN\_ID>/playwright-results.json` và `junit.xml` |

| Ảnh và log của cả nhóm | `reports/evidence/group/<RUN\_ID>/screenshots/` và `reports/evidence/group/<RUN\_ID>/logs/` |

| Thống kê của lượt chạy | `reports/evidence/group/<RUN\_ID>/summary.json` |

| Ảnh và phân loại kết quả của Nam | `screenshots/runs/<RUN\_ID>/` và `reports/test-results/<RUN\_ID>/assessment.json` |

| Báo cáo tái kiểm defect của Nam | `reports/assignment9-evidence/<RUN\_ID>/html-report/` và `assessment.json` |



Mở từng ca trong báo cáo HTML để xem kết quả, thông báo lỗi và các tệp đính kèm. Dùng `<RUN\_ID>` của đúng lượt khi đối chiếu ảnh và log.



\[GitHub dự án](https://github.com/Oneloc123/Software-Testing-Group12) · \[Test Cases](https://docs.google.com/spreadsheets/d/1wrkdcNGu5r3Na2aPEN8ZU6CQ93wlo7zulGoj2DNdjzI/edit) · \[Defect List](https://docs.google.com/spreadsheets/d/1LEBGlcBryalgWaWaH9Bt6E18jNVLXyKYQsfebIS0IvU/edit) · \[Test Report \& Evidence](https://drive.google.com/drive/folders/1MvSpcXnamGw4wk8RoEGZ9umwyX2-Rk3t)





