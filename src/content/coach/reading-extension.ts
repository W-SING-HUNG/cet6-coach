import type { CoachLesson } from "@/domain/coach";
import { question as q } from "./question";

export const readingExtension: CoachLesson[] = [
  {
    id: "reading-evidence", track: "reading", title: "从数据推到结论，哪一步越界了",
    tip: "先圈出研究对象、比较条件和结果，再核对选项的每一个判断。尤其留意作者只观察了什么，又没有测量什么。",
    example: "Students who chose morning seminars reported less fatigue. Their sleep schedules were not recorded.",
    walkthrough: "分组是学生自选的，作息差异并未记录。早课组自报疲劳较少有依据，改上早课就能缓解疲劳则缺少因果证据。",
    questions: [
      q("Volunteers who cycled to work took fewer sick days, even after age was taken into account.", "Volunteers", "这项观察最直接支持哪一项？", 1,
        ["骑车必然改善健康", "其他生活习惯也可能存在差异。"], ["参与者中骑行者病假较少", "比较来自参与者的病假记录，结论保留了对象和指标。"], ["年龄是唯一的影响因素", "校正了年龄并不能排除其他因素。"]),
      q("The gallery welcomed twice as many visitors in June as in May. Admission became free in June, when a major exhibition opened.", "a major exhibition opened", "为何不能把增长全部归功于免费？", 2,
        ["没有说人数是否增长", "twice as many 已说明人数变化。"], ["免费是在七月开始的", "原文把免费时间写在六月。"], ["同期还有大型展览开幕", "两件事同时发生，无法单独确定其中一项的贡献。"]),
      q("Of the 80 tenants who replied to the survey, 56 favoured the new heating system.", "who replied", "哪一个比例得到直接支持？", 0,
        ["回复者中七成赞成", "56 除以 80 是 70%，分母是回复的租户。"], ["全楼七成赞成", "全楼的租户数和其余意见未知。"], ["三成回复者明确反对", "未赞成也可能包括尚未表态。"]),
      q("After two weeks, both groups read faster, but only one group had used the new app.", "both groups", "判断应用是否带来额外帮助，还应比较什么？", 2,
        ["应用的下载次数", "下载量不能说明阅读速度的变化。"], ["实验所在的月份", "月份不能区分两组的改进。"], ["两组速度各自提高多少", "两组都有进步，需要比较进步幅度才能判断额外收益。"]),
      q("A trial found no statistically significant difference in recall between the two methods. Its small sample limited the analysis.", "small sample", "下面哪个结论最谨慎？", 1,
        ["两种方法完全等效", "小样本下未检出差异不能证明等效。"], ["本次试验未检出显著差异", "既保留统计结论，也把范围限定在本次试验内。"], ["两种方法都无效", "比较方法之间的差异不等于比较有无训练的效果。"]),
      q("The redesigned form cut the time needed to submit an application. Whether it reduced errors was not examined.", "was not examined", "能确定的改进是什么？", 0,
        ["提交申请耗时缩短", "cut the time 直接指出效率变化。"], ["申请错误减少", "错误率没有被评估。"], ["申请获批更快", "提交时间与审批耗时属于不同指标。"]),
    ],
  },
];
