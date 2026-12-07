# 双台位高速波形采集与独立复核

本地模拟板卡，Node.js 22+（无第三方依赖）。运行 npm test 检查板卡、来件及既有读取端。

## 本地板卡契约

`fixtures/board.json` 为同一块桌面实训板的插槽、各采样实际步长（台面时间单位为 ms）、原始计数、校准、触发器及高速接通时间。计数器低八位计数，起点与每 ms 的增量均提供；锚点给出绝对台面时间、启动代与展开计数。不能把 CPU 通知当作锚点。原始采样为带符号 ADC 整数，物理量换算 `(raw-offset)*256/gainQ8`。示波板在指定台位实际生成带有触发上下沿的合成波形。

`node hardware/scope.mjs fixtures/board.json < command.json` 可直接运行板卡，输入为一组实际操作，输出为板卡读数。也可导入 `Scope` 调用同样的设备方法：`anchor(station, channel, time)`、`arm({station,mode,start,end,bank})`、`advance(time)`、`read(station,mode,bank)`、`release(...)`、`reset(time)`、`trigger(station,time)`。独立低速记录器每台有两页；高速通道的两个 960 字节页共用。采样每条 6 字节（启动代 uint16LE、低位时钟 uint8、实际通道 uint8、采样值 int16LE）。`read` 报告页号、代次、覆盖、有效长度、实际 DMA 完成、通知时间与 `data`（十六进制），中止时可能只读到部分页。任何一次新写会使原页返回新的序号。通知可能落在复位之后。`arm` 只能在开始前预约未来窗。低速页独立于高速卡。

`fixtures/classes.json` 中两份预约同时抵达。高速卡一次仅能接到一个台位，80 ms 高速窗需要 80 个连续 1 ms 样本；切换时不能在同一窗补回完整高速记录，两份低速窗均可独立用 10 个样本交付。未来两段开放窗可用于真实补采，波形和触发记录会随窗变化。物理触发须通过独立触发器接口实际读取。`fixtures/branch-A.json`、`branch-B.json` 是两种真实板卡操作的输入，可直接送给上述接口。操作文件用于演示硬件，交件与预约均需新程序实现。

旧读端 `compat/curve.mjs` 接收 `CV01` 格式，4 字节魔数、2 字节 LE 样本数、1 字节步长、1 字节台位编号（1/2）、4 字节 LE 首样本台面时间，随后为连续 int16LE ADC 样本与 uint32LE CRC32（所有前置字节）。调用 `node compat/curve.mjs curve.bin`。

另一教室的独立复算端 `compat/recheck.mjs` 接收 JSON `{capture,anchor,trigger}`，三个字段分别为读板返回、采样锚点、独立触发读数。它检查完整高速记录、样本时间轴及触发后首次过阈值的偏差，可由 `node compat/recheck.mjs receipt.json` 单独执行。完整低速记录也可以由旧读端读取。两端仅为已有的消费契约。

## 新型双通道前端与独立校验盒

`fixtures/front-end.json` 是第二个台位更换前端后的量程和现场工况。`node hardware/front-end.mjs fixtures/front-end.json < operations.json` 可独立运行。操作 `arm` 实际预约同一高速卡，再凭已接通的页序号执行 `capture({from,to,channels,token,page})`。`setRange({at,range,lead})` 真实换接输入；`mark(at)` 从独立光脉冲读头取局部计数与台面时钟的包络；`probe({at,load})` 实际施加校验盒两个已知电平并读取活跃前端。采集返回高低端触顶标志、6 字节原生采样帧（字节 0–1 为锁定代、2 为低位计数、3 为通道编码、4–5 ADC int16LE）及实际换接号。记录里的索引由 DMA 推进，不是台面时间。`capture` 会推进硬件到窗结束并让独立光脉冲头记录期间的边沿；校验与光脉冲读数应按实际先后采集。参照盒记录可由 `evidence()` 独立取出。换接、失锁和重新锁定都会破坏旧系数的适用性，标志与原始字节必须关联同一物理换接，不能隔代挪用。

`compat/phase-reader.mjs` 读取由学生端提交的 JSON。`segments` 数组的元素是 `{range,token,channel,bytes,points,proof}`。`bytes` 为真实 ADC 帧十六进制，`points` 中每项 `{time,value,error}` 表示对同序原始字节的校正；`proof` 为该换接的前端校验盒读数和光脉冲记录 `{probe,marks}`。每段须逐拍保持 1 ms，覆盖独立触发前后至少 30 ms，包含第一次过 40 mV 的时刻。两个不同通道各自实际复算后，该端返回相对时差；它不会挑选量程、修正失锁、拼接源页或组织真实补采。运行 `node compat/phase-reader.mjs results.json` 检查交件。

## 双率门片和证据片

`hardware/duplex-sampler.mjs` 的 `DuplexSampler(scope, config)` 与原设备实际共用一个 `Scope` 高速接点。`latch({endpoint,at_ns,event,witness:"coil-trigger"})` 只在该事件真实线到位时返回实体的低16位计数和代，`anchor(endpoint,reference_ns)` 取独立时间界。`acquire({station,page,event,from_ms,to_ms,probe_mount})` 须有真实高页预约且按实际装配执行。两个采样头实际返回两片独立临时页，`inspect(endpoint)` 给各自有效字节数和原件身份，`read({endpoint,page,epoch,offset,length})` 按当前页逐段读真数据，每次最多144 B。记录小端依次页标记 u16、低16位时标、ADC i16、此页采样序号 u16、前8字节 CRC32。完整掉电会丢采样页，实体独立触发历史仍可查询。配置给两个采样频率、独立计数刻度、锚点允许误差、真实校验的前端滞后界、增益和偏置。`actual_delay_ns`/`differential_delay_ns` 是虚拟试样物理生成参数，业务通过真实读出的 ADC 与可测校验证明交件。采样先后依据与阈值按实际装配正反判定。

`node hardware/trace-chip.mjs 0 盘` 是独立证据复制板，TCP JSON行。status、read(address,length)、write(boot,address,hex,actual_prefix)，8192 B、64 B事务边界，掉电只保已写前缀，重新开进程启动代递增。既有收件签发时的原件不可覆盖，片内如何识别完整证据及恢复是新程序的业务。复测要保独立原领件，不得借用相同字节替后继新板。

node hardware/phaser.mjs quick 0 盘（或hold）是当前头的物理相位寄存器， TCP JSON read，rephase 当前boot/us/phase/witness=actual-clock，实际再锁定需要600µs；run 当前boot/us/material/mount/reference及送入替身的相对原始 signal（递增us和mv）。返回每头自己的16字节真实采样，0xd085、boot和侧各u8、局部低计数/相位u16、电平i16、参考CRC低16位、CRC32。rephase-door.json给已有独立参考台可证明的单次脉冲、同件不同采样相位和异件不可比较情况。句中的物理包络由独立参考得到，不需要从裸离散点假设任意插值。

相位板由 quick 侧的独立门见证实际占用当前高速窗；gate 带 boot/us/material/mount/reference、from/until 和 witness=reference-contact，冲突拒绝。hold 以第四参数传入 quick 当前门盘。run 必须有本代实体、实际在位参比及同一当班真实高速窗，不能直接用旧来件占过路。两段独立合法窗口见 rephase-door.json。
