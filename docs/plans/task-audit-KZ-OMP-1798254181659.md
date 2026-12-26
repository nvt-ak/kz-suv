# Audit bằng chứng: KZ-OMP-1798254181659

Ngày đánh giá bổ sung: 2026-12-26. Đây là assessment sau thời điểm thực hiện task, không phải acceptance hồi tố.

## Phạm vi và phương pháp

- Baseline: phản hồi MCP `get_task_evidence` đã thu thập cho task.
- Bổ sung: truy vấn SQLite bằng `DatabaseSync` với `readOnly: true` trên journal local được cấu hình, chỉ lọc đúng task và xuất aggregate metadata; không in prompt, command, output, instruction content, token hoặc actor identity.
- Không sửa journal, binding, approval hay acceptance; không chạy lại công việc của task.
- Không truy cập transcript ngoài journal để suy đoán các đoạn chưa thu thập.

## Kết quả phục hồi từ retained evidence

| Chỉ số | Kết quả |
|---|---:|
| Tool calls | 37 |
| Tool attempts | 37 |
| Calls có audit metadata | 37 |
| Attempts outcome success | 36 |
| Attempts outcome failure | 1 |
| Calls có check labels | 0 |
| Calls có target metadata | 0 |
| Calls có effect unknown | 29 |
| Instruction source records | 4 |
| Continuation execution bindings | 0 |
| Acceptance records | 0 |

| Tool/action | Effect | Calls |
|---|---|---:|
| `eval` / other | unknown | 28 |
| `bash` / shell | unknown | 1 |
| `read` / read | none | 3 |
| `todo` / other | none | 5 |

Calls, attempts và source records trong provenance đều có revision và execution field. Điều này không thay thế continuation binding: MCP phân loại các execution references là `legacy_explicit`. 71 unlinked facts của dossier baseline không được tự gán vào các execution đó chỉ vì cùng session/thời điểm.

Task progress chỉ có các state `intake`, `observed_session`, `turn_ended`, mỗi state một record trong lần đọc. Không có acceptance record được trả về.

## Đánh giá

1. **Thông tin có nhưng MCP cũ chưa xuất:** tên tool, outcome và audit metadata được giữ cho cả 37 calls. Structured drill-down có thể giúp reviewer khai thác phần này mà không cần raw database access.
2. **Giới hạn capture/classification:** 29 calls có effect unknown; riêng 28 calls qua `eval` không cung cấp tác động bên trong dưới dạng check/target metadata. Không được diễn giải effect unknown thành read-only hoặc không sửa file.
3. **Verification chưa đủ căn cứ:** không có check labels trong retained calls. Không chứng minh chưa từng chạy check bên trong `eval`; cũng không chứng minh có check pass. Không có target metadata để xác nhận check coverage với thay đổi.
4. **Failure:** có một attempt failure. Aggregate outcome không cho phép kết luận đó là lỗi sản phẩm, đã phục hồi hay còn tồn đọng. Recovery cần so sánh evidence trong cùng revision/execution và thao tác phù hợp, không dùng một success bất kỳ sau đó.
5. **Instruction compliance:** bốn source records không chứng minh loaded hoặc tuân thủ. Không bổ sung claim compliance từ tên file/hash.
6. **Acceptance:** turn-end không phải technical/Human acceptance. Không tạo acceptance mới từ assessment này.

## Phần vẫn unknown

- Yêu cầu nghiệp vụ được đáp ứng đến đâu và artifact chính xác tại thời điểm làm task.
- Các thao tác lồng trong `eval`, file thay đổi và check outcome/scope nếu không có structured evidence tương ứng.
- Independent review, technical acceptance, Human acceptance, regression và rework.
- Quan hệ execution của các facts thiếu execution ID.

## Hướng xử lý

- Dùng structured MCP detail mới để review metadata retained; đây là thay đổi về khả năng truy xuất, không sửa observation lịch sử.
- Khi cần kết luận chức năng, xác định candidate/artifact được phép truy cập và criterion từ contract; thực hiện assessment/check mới với authority phù hợp.
- Kết quả check mới chỉ chứng minh artifact tại thời điểm check mới. Không backdate hoặc biến nó thành bằng chứng agent đã check ở thời điểm cũ.
- Phần không có retained explicit correlation giữ unknown; không nối bằng session/timestamp hoặc backfill giả.

Liên quan: [brief và plan triển khai](task-audit-evidence-agent-workflow.md).
